import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  BatteryWarning,
  BellRing,
  ChevronDown,
  ChevronRight,
  Cpu,
  EyeOff,
  Fan,
  Flame,
  FolderTree,
  Layers,
  Network,
  Plus,
  RotateCcw,
  Signal,
  Sliders,
  Thermometer,
  Zap,
} from 'lucide-react';
import {
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonThresholdConfig,
  PortStatus,
} from '../types/olt';
import {
  DEFAULT_PON_THRESHOLDS,
  evaluatePonPort,
  PonThresholdEvaluation,
} from '../utils/ponThresholds';
import {
  analyzeUplinkPort,
  loadUplinkConfigs,
  UplinkCustomConfig,
  UplinkTelemetrySummary,
} from '../utils/uplinkTelemetry';

interface OltChassisProps {
  ports: OltPort[];
  onus?: OnuDevice[];
  systemInfo: OltSystemInfo;
  thresholds?: PonThresholdConfig;
  selectedPortId: string | null;
  onSelectPort: (portId: string) => void;
  onInspectOnu?: (onu: OnuDevice) => void;
  highlightedStatus: PortStatus | null;
  onToggleLegendStatus: (status: PortStatus | null) => void;
  hasActiveAlarms: boolean;
  onOpenStatisticsThresholds?: () => void;
  onOpenPortInsights?: (portId?: string) => void;
}

type ChassisOverlayMode = 'bandwidth' | 'rx-power' | 'off';
type HeatTier = 'normal' | 'moderate' | 'congested' | 'inactive';
type RxHeatTier = 'optimal' | 'marginal' | 'failing' | 'inactive';
type OnuRxBucket = 'critical' | 'weak' | 'marginal' | 'optimal';

interface ClassifiedOnuRx {
  onu: OnuDevice;
  bucket: OnuRxBucket;
  sortScore: number;
}

interface PonUtilizationInfo {
  port: OltPort;
  aggregateMbps: number;
  downMbps: number;
  upMbps: number;
  capacityMbps: number;
  utilizationPct: number;
  activeOnuCount: number;
  totalOnuCount: number;
  tier: HeatTier;
  rxTier: RxHeatTier;
  optimalCount: number;
  marginalCount: number;
  weakCount: number;
  criticalCount: number;
  failingCount: number;
  classifiedOnus: ClassifiedOnuRx[];
  failingOnus: ClassifiedOnuRx[];
  evalInfo: PonThresholdEvaluation;
}

function parseSingleSpeedMbps(token: string): number {
  const clean = token.trim().toUpperCase();
  const num = parseFloat(clean);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (clean.includes('G')) return num * 1000;
  if (clean.includes('M')) return num;
  if (clean.includes('K')) return num / 1000;
  return num;
}

function parsePonCapacityMbps(speed: string): number {
  if (!speed) return 2500;
  if (speed.includes('/')) {
    const parts = speed.split('/').map(parseSingleSpeedMbps).filter((v) => v > 0);
    if (parts.length >= 2) {
      return parts.reduce((sum, v) => sum + v, 0);
    }
    if (parts.length === 1) return parts[0];
  }
  const single = parseSingleSpeedMbps(speed);
  return single > 0 ? single : 2500;
}

function getHeatTier(pct: number, status: PortStatus): HeatTier {
  if (status !== 'Up') return 'inactive';
  if (pct > 80) return 'congested';
  if (pct >= 50) return 'moderate';
  return 'normal';
}

const FIBER_SECTOR_STORAGE_KEY = 'olt_pon_fiber_sectors_v1';
const COLLAPSED_SECTORS_STORAGE_KEY = 'olt_collapsed_fiber_sectors_v1';
const SECTOR_VIEW_STORAGE_KEY = 'olt_sector_view_enabled_v1';
const CUSTOM_SECTORS_STORAGE_KEY = 'olt_custom_fiber_sectors_v1';
const DEFAULT_FIBER_SECTORS = ['North', 'South', 'East', 'West'] as const;

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeSectorName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 32);
}

function inferDefaultFiberSector(port: OltPort, index: number, totalPonCount: number): string {
  if (port.fiberSector && port.fiberSector.trim()) {
    return normalizeSectorName(port.fiberSector);
  }
  const desc = (port.description || '').toLowerCase();
  if (/\bnorth\b/.test(desc)) return 'North';
  if (/\bsouth\b/.test(desc)) return 'South';
  if (/\beast\b/.test(desc)) return 'East';
  if (/\bwest\b/.test(desc)) return 'West';

  if (totalPonCount <= 2) return 'North';
  if (totalPonCount <= 4) {
    if (index < 2) return 'North';
    if (index === 2) return 'South';
    return 'East';
  }

  const blockSize = Math.max(2, Math.ceil(totalPonCount / 4));
  const sectorIdx = Math.floor(index / blockSize);
  if (sectorIdx < DEFAULT_FIBER_SECTORS.length) {
    return DEFAULT_FIBER_SECTORS[sectorIdx];
  }
  return `Sector ${sectorIdx + 1}`;
}

interface FiberSectorSummary {
  sectorName: string;
  ports: OltPort[];
  stats: PonUtilizationInfo[];
  upCount: number;
  downCount: number;
  totalOnus: number;
  activeOnus: number;
  aggregateMbps: number;
  capacityMbps: number;
  utilizationPct: number;
  failingOnuCount: number;
  alertCount: number;
  worstRxDbm: number | null;
  hasSelectedPort: boolean;
  portRangeLabel: string;
}

function classifyOnuRx(
  onu: OnuDevice,
  minRxDbm: number,
  maxRxDbm: number
): ClassifiedOnuRx {
  const rx = onu.rxPowerDbm;
  if (
    onu.status === 'LOS' ||
    (onu.status !== 'Online' && rx === null) ||
    (rx !== null && rx < minRxDbm - 2.5)
  ) {
    const severityOffset = rx !== null ? rx : -45;
    return { onu, bucket: 'critical', sortScore: 0 + severityOffset * 0.01 };
  }
  if (
    (rx !== null && rx < minRxDbm) ||
    onu.status === 'Offline' ||
    onu.status === 'Dying Gasp'
  ) {
    const severityOffset = rx !== null ? rx : -35;
    return { onu, bucket: 'weak', sortScore: 100 + severityOffset * 0.01 };
  }
  if (rx !== null && (rx < minRxDbm + 2 || rx > maxRxDbm)) {
    return { onu, bucket: 'marginal', sortScore: 200 + rx * 0.01 };
  }
  return { onu, bucket: 'optimal', sortScore: 300 + (rx ?? -20) * 0.01 };
}

const HEAT_STYLES: Record<
  HeatTier,
  {
    label: string;
    range: string;
    cageClass: string;
    thermalFillClass: string;
    barClass: string;
    textClass: string;
    strokeColor: string;
    coreColor: string;
    badgeClass: string;
    swatchClass: string;
  }
> = {
  normal: {
    label: 'Normal',
    range: '< 50%',
    cageClass:
      'bg-emerald-500/20 border-emerald-400/90 shadow-[0_0_12px_rgba(16,185,129,0.32)] hover:border-emerald-300',
    thermalFillClass: 'bg-emerald-400/25',
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
    strokeColor: '#34D399',
    coreColor: '#6EE7B7',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    swatchClass: 'bg-emerald-400 border-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.45)]',
  },
  moderate: {
    label: 'Moderate',
    range: '50–80%',
    cageClass:
      'bg-yellow-500/25 border-yellow-400 shadow-[0_0_15px_rgba(250,204,21,0.42)] hover:border-yellow-300',
    thermalFillClass: 'bg-yellow-400/30',
    barClass: 'bg-yellow-400',
    textClass: 'text-yellow-300',
    strokeColor: '#FACC15',
    coreColor: '#FEF08A',
    badgeClass: 'bg-yellow-500/15 text-yellow-200 border-yellow-400/50',
    swatchClass: 'bg-yellow-400 border-yellow-300 shadow-[0_0_8px_rgba(250,204,21,0.45)]',
  },
  congested: {
    label: 'Congested',
    range: '> 80%',
    cageClass:
      'bg-rose-500/30 border-rose-400 shadow-[0_0_18px_rgba(244,63,94,0.58)] hover:border-rose-300',
    thermalFillClass: 'bg-rose-500/35',
    barClass: 'bg-rose-500',
    textClass: 'text-rose-300',
    strokeColor: '#FB7185',
    coreColor: '#FDA4AF',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/60',
    swatchClass: 'bg-rose-500 border-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.55)]',
  },
  inactive: {
    label: 'Inactive',
    range: 'Down',
    cageClass: 'bg-[#171236] border-[#352E60] opacity-75',
    thermalFillClass: 'bg-transparent',
    barClass: 'bg-slate-600',
    textClass: 'text-slate-400',
    strokeColor: '#64748B',
    coreColor: '#64748B',
    badgeClass: 'bg-slate-700/30 text-slate-400 border-slate-600/40',
    swatchClass: 'bg-slate-600 border-slate-500',
  },
};

const RX_HEAT_STYLES: Record<
  RxHeatTier,
  {
    label: string;
    cageClass: string;
    thermalFillClass: string;
    barClass: string;
    textClass: string;
    strokeColor: string;
    coreColor: string;
    badgeClass: string;
    swatchClass: string;
  }
> = {
  optimal: {
    label: 'Optimal',
    cageClass:
      'bg-emerald-500/20 border-emerald-400/90 shadow-[0_0_12px_rgba(16,185,129,0.32)] hover:border-emerald-300',
    thermalFillClass: 'bg-emerald-400/25',
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
    strokeColor: '#34D399',
    coreColor: '#6EE7B7',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    swatchClass: 'bg-emerald-400 border-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.45)]',
  },
  marginal: {
    label: 'Marginal',
    cageClass:
      'bg-amber-500/25 border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.42)] hover:border-amber-300',
    thermalFillClass: 'bg-amber-400/30',
    barClass: 'bg-amber-400',
    textClass: 'text-amber-300',
    strokeColor: '#FBBF24',
    coreColor: '#FDE68A',
    badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/50',
    swatchClass: 'bg-amber-400 border-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.45)]',
  },
  failing: {
    label: 'Failing',
    cageClass:
      'bg-rose-500/30 border-rose-400 shadow-[0_0_18px_rgba(244,63,94,0.58)] hover:border-rose-300',
    thermalFillClass: 'bg-rose-500/35',
    barClass: 'bg-rose-500',
    textClass: 'text-rose-300',
    strokeColor: '#FB7185',
    coreColor: '#FDA4AF',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/60',
    swatchClass: 'bg-rose-500 border-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.55)]',
  },
  inactive: {
    label: 'No ONUs',
    cageClass: 'bg-[#171236] border-[#352E60] opacity-75',
    thermalFillClass: 'bg-transparent',
    barClass: 'bg-slate-600',
    textClass: 'text-slate-400',
    strokeColor: '#64748B',
    coreColor: '#64748B',
    badgeClass: 'bg-slate-700/30 text-slate-400 border-slate-600/40',
    swatchClass: 'bg-slate-600 border-slate-500',
  },
};

const ONU_BUCKET_CELL_CLASS: Record<OnuRxBucket, string> = {
  critical: 'bg-rose-500 shadow-[0_0_4px_rgba(244,63,94,0.85)]',
  weak: 'bg-orange-400',
  marginal: 'bg-amber-300',
  optimal: 'bg-emerald-400/85',
};

const FiberIcon: React.FC<{
  active?: boolean;
  selected?: boolean;
  shutdown?: boolean;
  strokeColor?: string;
  coreColor?: string;
}> = React.memo(({ active, selected, shutdown, strokeColor, coreColor }) => {
  const stroke =
    strokeColor ||
    (selected ? '#F59E0B' : active ? '#34D399' : shutdown ? '#64748B' : '#7E76AC');
  const core = coreColor || (active ? '#34D399' : stroke);
  return (
    <svg
      width="26"
      height="18"
      viewBox="0 0 28 18"
      fill="none"
      aria-hidden="true"
      className="relative z-10"
    >
      <rect x="1.5" y="1.5" width="25" height="15" rx="1.5" stroke={stroke} strokeWidth="1.2" />
      <circle cx="9.5" cy="9" r="3.6" stroke={stroke} strokeWidth="1.2" />
      <circle cx="18.5" cy="9" r="3.6" stroke={stroke} strokeWidth="1.2" />
      <circle cx="9.5" cy="9" r="1.2" fill={core} />
      <circle cx="18.5" cy="9" r="1.2" fill={core} />
    </svg>
  );
});

const CopperRj45Icon: React.FC<{ active?: boolean; selected?: boolean; shutdown?: boolean }> =
  React.memo(({ active, selected, shutdown }) => {
    const stroke = selected
      ? '#F59E0B'
      : active
      ? '#34D399'
      : shutdown
      ? '#64748B'
      : '#7E76AC';
    return (
      <svg width="24" height="18" viewBox="0 0 24 18" fill="none" aria-hidden="true">
        <path
          d="M3 16V4.5H7V2.5H17V4.5H21V16H3Z"
          stroke={stroke}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <line x1="7" y1="15.5" x2="7" y2="12" stroke={stroke} strokeWidth="1" />
        <line x1="10.3" y1="15.5" x2="10.3" y2="12" stroke={stroke} strokeWidth="1" />
        <line x1="13.7" y1="15.5" x2="13.7" y2="12" stroke={stroke} strokeWidth="1" />
        <line x1="17" y1="15.5" x2="17" y2="12" stroke={stroke} strokeWidth="1" />
      </svg>
    );
  });

interface VoltageRailEvaluation {
  voltageV: number;
  nominalLabel: '12V' | '24V' | '48V';
  minV: number;
  maxV: number;
  warnBelowV: number;
  critBelowV: number;
  fillPct: number;
  severity: 'optimal' | 'warning' | 'critical';
}

const evaluateVoltageRail = (voltageV: number): VoltageRailEvaluation => {
  const nominalLabel: '12V' | '24V' | '48V' =
    voltageV >= 40 ? '48V' : voltageV >= 20 ? '24V' : '12V';

  const bounds =
    nominalLabel === '48V'
      ? { minV: 42.0, critBelowV: 44.0, warnBelowV: 46.5, maxV: 56.0 }
      : nominalLabel === '24V'
      ? { minV: 21.0, critBelowV: 22.0, warnBelowV: 23.2, maxV: 28.8 }
      : { minV: 10.5, critBelowV: 11.5, warnBelowV: 12.2, maxV: 14.5 };

  const fillPct = Number(
    Math.max(
      0,
      Math.min(100, ((voltageV - bounds.minV) / (bounds.maxV - bounds.minV)) * 100)
    ).toFixed(1)
  );

  let severity: 'optimal' | 'warning' | 'critical' = 'optimal';
  if (voltageV < bounds.critBelowV) {
    severity = 'critical';
  } else if (voltageV < bounds.warnBelowV) {
    severity = 'warning';
  }

  return {
    voltageV,
    nominalLabel,
    ...bounds,
    fillPct,
    severity,
  };
};

interface BatteryUpsTelemetrySummary {
  available: boolean;
  batteryRail: VoltageRailEvaluation | null;
  upsRail: VoltageRailEvaluation | null;
  inputVoltageV: number | null;
  chargePct: number | null;
  isLowBatteryCharge: boolean;
  batteryState: NonNullable<OltSystemInfo['batteryState']>;
  upsInputState: NonNullable<OltSystemInfo['upsInputState']>;
  severity: 'optimal' | 'warning' | 'critical' | 'unavailable';
  statusLabel: string;
  ledClass: string;
  ledTitle: string;
}

const LOW_BATTERY_WARNING_THRESHOLD_PCT = 20;

const evaluateBatteryUpsTelemetry = (info: OltSystemInfo): BatteryUpsTelemetrySummary => {
  const hasBat =
    typeof info.batteryVoltageV === 'number' &&
    Number.isFinite(info.batteryVoltageV) &&
    info.batteryVoltageV > 0;
  const hasUps =
    typeof info.upsVoltageV === 'number' &&
    Number.isFinite(info.upsVoltageV) &&
    info.upsVoltageV > 0;
  const psuFallbackV =
    typeof info.psuVoltages?.[0] === 'number' &&
    Number.isFinite(info.psuVoltages[0]) &&
    info.psuVoltages[0] > 0
      ? info.psuVoltages[0]
      : null;

  const batteryRail = hasBat ? evaluateVoltageRail(info.batteryVoltageV as number) : null;
  const upsRail = hasUps ? evaluateVoltageRail(info.upsVoltageV as number) : null;
  const inputVoltageV = upsRail ? upsRail.voltageV : psuFallbackV;

  const chargePct =
    typeof info.batteryChargePct === 'number' && Number.isFinite(info.batteryChargePct)
      ? Math.max(0, Math.min(100, Math.round(info.batteryChargePct)))
      : null;
  const isLowBatteryCharge =
    chargePct !== null && chargePct < LOW_BATTERY_WARNING_THRESHOLD_PCT;

  const hasUpsState = Boolean(info.upsInputState && info.upsInputState !== 'Unavailable');
  const hasBatteryState = Boolean(info.batteryState && info.batteryState !== 'Unavailable');
  const available = Boolean(
    batteryRail || upsRail || chargePct !== null || hasUpsState || hasBatteryState
  );

  const batteryState: NonNullable<OltSystemInfo['batteryState']> =
    info.batteryState || (available ? 'Float' : 'Unavailable');
  const upsInputState: NonNullable<OltSystemInfo['upsInputState']> =
    info.upsInputState || (available ? 'AC Normal' : 'Unavailable');

  if (!available) {
    return {
      available: false,
      batteryRail: null,
      upsRail: null,
      inputVoltageV,
      chargePct: null,
      isLowBatteryCharge: false,
      batteryState: 'Unavailable',
      upsInputState: 'Unavailable',
      severity: 'unavailable',
      statusLabel: 'Not Reported',
      ledClass: 'bg-slate-600',
      ledTitle: 'BBU: Internal battery / UPS telemetry unavailable',
    };
  }

  let severity: 'optimal' | 'warning' | 'critical' = 'optimal';
  if (
    batteryRail?.severity === 'critical' ||
    upsRail?.severity === 'critical' ||
    batteryState === 'Fault' ||
    batteryState === 'Low' ||
    (chargePct !== null && chargePct < 10)
  ) {
    severity = 'critical';
  } else if (
    isLowBatteryCharge ||
    batteryRail?.severity === 'warning' ||
    upsRail?.severity === 'warning' ||
    batteryState === 'On Battery' ||
    upsInputState === 'Battery Backup' ||
    upsInputState === 'Bypass'
  ) {
    severity = 'warning';
  }

  const statusLabel = isLowBatteryCharge
    ? `Low Battery (${chargePct}%)`
    : severity === 'critical'
    ? batteryState === 'Fault'
      ? 'Battery Fault'
      : 'Low Voltage'
    : severity === 'warning'
    ? batteryState === 'On Battery' || upsInputState === 'Battery Backup'
      ? 'On Battery'
      : 'Voltage Margin'
    : batteryState === 'Charging'
    ? 'Charging'
    : 'Nominal';

  const ledClass =
    severity === 'critical' || isLowBatteryCharge
      ? 'bg-rose-400 shadow-[0_0_6px_#FB7185] animate-pulse'
      : severity === 'warning'
      ? 'bg-amber-400 shadow-[0_0_6px_#FBBF24]'
      : 'bg-emerald-400 shadow-[0_0_6px_#34D399]';

  const parts: string[] = [];
  if (chargePct !== null) parts.push(`Charge ${chargePct}%`);
  if (inputVoltageV !== null) parts.push(`Input ${inputVoltageV.toFixed(2)}V`);
  if (batteryRail) parts.push(`Battery ${batteryRail.voltageV.toFixed(2)}V (${batteryRail.nominalLabel})`);
  parts.push(`UPS ${upsInputState}`);

  return {
    available: true,
    batteryRail,
    upsRail,
    inputVoltageV,
    chargePct,
    isLowBatteryCharge,
    batteryState,
    upsInputState,
    severity,
    statusLabel,
    ledClass,
    ledTitle: `BBU ${statusLabel}: ${parts.join(' · ')}`,
  };
};

export const OltChassis: React.FC<OltChassisProps> = React.memo(({
  ports,
  onus = [],
  systemInfo,
  thresholds = DEFAULT_PON_THRESHOLDS,
  selectedPortId,
  onSelectPort,
  onInspectOnu,
  highlightedStatus,
  onToggleLegendStatus,
  hasActiveAlarms,
  onOpenStatisticsThresholds,
  onOpenPortInsights,
}) => {
  const [overlayMode, setOverlayMode] = useState<ChassisOverlayMode>('bandwidth');
  const [highlightedHeatTier, setHighlightedHeatTier] = useState<HeatTier | null>(null);
  const [highlightedRxTier, setHighlightedRxTier] = useState<RxHeatTier | null>(null);
  const [hoveredPonId, setHoveredPonId] = useState<string | null>(null);
  const [healthTelemetryExpanded, setHealthTelemetryExpanded] = useState(true);
  const [sectorViewEnabled, setSectorViewEnabled] = useState<boolean>(() =>
    readJsonStorage<boolean>(SECTOR_VIEW_STORAGE_KEY, true)
  );
  const [sectorOverrides, setSectorOverrides] = useState<Record<string, string>>(() =>
    readJsonStorage<Record<string, string>>(FIBER_SECTOR_STORAGE_KEY, {})
  );
  const [collapsedSectors, setCollapsedSectors] = useState<Record<string, boolean>>(() =>
    readJsonStorage<Record<string, boolean>>(COLLAPSED_SECTORS_STORAGE_KEY, {})
  );
  const [customSectors, setCustomSectors] = useState<string[]>(() =>
    readJsonStorage<string[]>(CUSTOM_SECTORS_STORAGE_KEY, [])
  );
  const [sectorEditorOpen, setSectorEditorOpen] = useState(false);
  const [newSectorInput, setNewSectorInput] = useState('');
  const [uplinkConfigs, setUplinkConfigs] = useState<Record<string, UplinkCustomConfig>>(() =>
    loadUplinkConfigs()
  );

  useEffect(() => {
    const syncConfigs = () => setUplinkConfigs(loadUplinkConfigs());
    window.addEventListener('olt-uplink-config-updated', syncConfigs);
    window.addEventListener('storage', syncConfigs);
    return () => {
      window.removeEventListener('olt-uplink-config-updated', syncConfigs);
      window.removeEventListener('storage', syncConfigs);
    };
  }, []);

  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);
  const geCopperPorts = useMemo(() => ports.filter((p) => p.group === 'GE_COPPER'), [ports]);
  const geSfpPorts = useMemo(() => ports.filter((p) => p.group === 'GE_SFP'), [ports]);
  const xgePorts = useMemo(() => ports.filter((p) => p.group === 'XGE'), [ports]);
  const mgmtPort = useMemo(() => ports.find((p) => p.group === 'MGMT'), [ports]);
  const consolePort = useMemo(() => ports.find((p) => p.group === 'CONSOLE'), [ports]);

  const fiberUplinkSummaries = useMemo<UplinkTelemetrySummary[]>(() => {
    return [...geSfpPorts, ...xgePorts].map((p) =>
      analyzeUplinkPort(p, null, uplinkConfigs[p.id])
    );
  }, [geSfpPorts, xgePorts, uplinkConfigs]);

  const uplinkSummaryById = useMemo(() => {
    const map = new Map<string, UplinkTelemetrySummary>();
    for (const u of fiberUplinkSummaries) map.set(u.port.id, u);
    return map;
  }, [fiberUplinkSummaries]);

  const batteryTelemetry = useMemo(
    () => evaluateBatteryUpsTelemetry(systemInfo),
    [
      systemInfo.batteryVoltageV,
      systemInfo.upsVoltageV,
      systemInfo.psuVoltages,
      systemInfo.batteryChargePct,
      systemInfo.batteryState,
      systemInfo.upsInputState,
    ]
  );

  const onusByPon = useMemo(() => {
    const grouped = new Map<string, OnuDevice[]>();
    for (const o of onus) {
      const bucket = grouped.get(o.ponPortId);
      if (bucket) bucket.push(o);
      else grouped.set(o.ponPortId, [o]);
    }
    return grouped;
  }, [onus]);

  const ponUtilizationMap = useMemo(() => {
    const map = new Map<string, PonUtilizationInfo>();
    for (const port of ponPorts) {
      const portOnus = onusByPon.get(port.id) || [];
      const activeOnus = portOnus.filter((o) => o.status === 'Online' && o.active);
      const onuDown = activeOnus.reduce((s, o) => s + (o.rxMbps || 0), 0);
      const onuUp = activeOnus.reduce((s, o) => s + (o.txMbps || 0), 0);
      const capacityMbps = parsePonCapacityMbps(port.speed);
      const evalInfo = evaluatePonPort(port, portOnus, thresholds);

      const classifiedOnus = portOnus
        .map((onu) =>
          classifyOnuRx(onu, evalInfo.threshold.minRxDbm, evalInfo.threshold.maxRxDbm)
        )
        .sort((a, b) => a.sortScore - b.sortScore);

      const criticalCount = classifiedOnus.filter((c) => c.bucket === 'critical').length;
      const weakCount = classifiedOnus.filter((c) => c.bucket === 'weak').length;
      const marginalCount = classifiedOnus.filter((c) => c.bucket === 'marginal').length;
      const optimalCount = classifiedOnus.filter((c) => c.bucket === 'optimal').length;
      const failingCount = criticalCount + weakCount;
      const failingOnus = classifiedOnus.filter(
        (c) => c.bucket === 'critical' || c.bucket === 'weak' || c.bucket === 'marginal'
      );

      let rxTier: RxHeatTier = 'inactive';
      if (portOnus.length === 0) {
        rxTier = 'inactive';
      } else if (failingCount > 0 || port.status !== 'Up') {
        rxTier = 'failing';
      } else if (marginalCount > 0) {
        rxTier = 'marginal';
      } else {
        rxTier = 'optimal';
      }

      if (port.status !== 'Up') {
        map.set(port.id, {
          port,
          aggregateMbps: 0,
          downMbps: 0,
          upMbps: 0,
          capacityMbps,
          utilizationPct: 0,
          activeOnuCount: activeOnus.length,
          totalOnuCount: portOnus.length,
          tier: 'inactive',
          rxTier,
          optimalCount,
          marginalCount,
          weakCount,
          criticalCount,
          failingCount,
          classifiedOnus,
          failingOnus,
          evalInfo,
        });
        continue;
      }

      const portSum = (port.rxMbps || 0) + (port.txMbps || 0);
      const onuSum = onuDown + onuUp;
      const aggregateMbps = portSum > 0 ? portSum : onuSum;
      const downMbps = port.txMbps > 0 ? port.txMbps : onuDown;
      const upMbps = port.rxMbps > 0 ? port.rxMbps : onuUp;
      const rawPct = capacityMbps > 0 ? (aggregateMbps / capacityMbps) * 100 : 0;
      const utilizationPct = Number(Math.max(0, Math.min(100, rawPct)).toFixed(1));
      const tier = getHeatTier(utilizationPct, port.status);

      map.set(port.id, {
        port,
        aggregateMbps: Number(aggregateMbps.toFixed(1)),
        downMbps: Number(downMbps.toFixed(1)),
        upMbps: Number(upMbps.toFixed(1)),
        capacityMbps,
        utilizationPct,
        activeOnuCount: activeOnus.length,
        totalOnuCount: portOnus.length,
        tier,
        rxTier,
        optimalCount,
        marginalCount,
        weakCount,
        criticalCount,
        failingCount,
        classifiedOnus,
        failingOnus,
        evalInfo,
      });
    }
    return map;
  }, [ponPorts, onusByPon, thresholds]);

  const ponStatsList = useMemo(
    () =>
      ponPorts
        .map((p) => ponUtilizationMap.get(p.id))
        .filter((item): item is PonUtilizationInfo => Boolean(item)),
    [ponPorts, ponUtilizationMap]
  );

  const thresholdBreachedPons = useMemo(
    () => ponStatsList.filter((item) => item.evalInfo.hasAlert),
    [ponStatsList]
  );

  const congestedPons = useMemo(
    () => ponStatsList.filter((item) => item.tier === 'congested'),
    [ponStatsList]
  );
  const moderatePons = useMemo(
    () => ponStatsList.filter((item) => item.tier === 'moderate'),
    [ponStatsList]
  );

  const failingRxPons = useMemo(
    () => ponStatsList.filter((item) => item.rxTier === 'failing'),
    [ponStatsList]
  );
  const marginalRxPons = useMemo(
    () => ponStatsList.filter((item) => item.rxTier === 'marginal'),
    [ponStatsList]
  );
  const totalFailingOnus = useMemo(
    () => ponStatsList.reduce((sum, item) => sum + item.failingCount, 0),
    [ponStatsList]
  );

  const inspectedPon = useMemo(() => {
    if (hoveredPonId && ponUtilizationMap.has(hoveredPonId)) {
      return ponUtilizationMap.get(hoveredPonId) || null;
    }
    if (selectedPortId && ponUtilizationMap.has(selectedPortId)) {
      return ponUtilizationMap.get(selectedPortId) || null;
    }
    if (ponStatsList.length === 0) return null;
    if (overlayMode === 'rx-power') {
      return [...ponStatsList].sort((a, b) => b.failingCount - a.failingCount)[0];
    }
    return [...ponStatsList].sort((a, b) => b.utilizationPct - a.utilizationPct)[0];
  }, [hoveredPonId, selectedPortId, ponUtilizationMap, ponStatsList, overlayMode]);

  const handleChangeOverlayMode = (nextMode: ChassisOverlayMode) => {
    setOverlayMode(nextMode);
    setHighlightedHeatTier(null);
    setHighlightedRxTier(null);
  };

  const resolvedPortSectorMap = useMemo(() => {
    const map = new Map<string, string>();
    ponPorts.forEach((port, idx) => {
      const override = sectorOverrides[port.id];
      const sector =
        override && override.trim()
          ? normalizeSectorName(override)
          : inferDefaultFiberSector(port, idx, ponPorts.length);
      map.set(port.id, sector);
    });
    return map;
  }, [ponPorts, sectorOverrides]);

  const availableSectorOptions = useMemo(() => {
    const seen = new Set<string>([...DEFAULT_FIBER_SECTORS]);
    for (const s of customSectors) {
      const clean = normalizeSectorName(s);
      if (clean) seen.add(clean);
    }
    for (const s of resolvedPortSectorMap.values()) {
      if (s) seen.add(s);
    }
    return Array.from(seen);
  }, [customSectors, resolvedPortSectorMap]);

  const fiberSectorGroups = useMemo<FiberSectorSummary[]>(() => {
    const grouped = new Map<string, OltPort[]>();
    for (const port of ponPorts) {
      const sector = resolvedPortSectorMap.get(port.id) || 'North';
      const bucket = grouped.get(sector);
      if (bucket) bucket.push(port);
      else grouped.set(sector, [port]);
    }

    const orderedNames = Array.from(grouped.keys()).sort((a, b) => {
      const ia = DEFAULT_FIBER_SECTORS.indexOf(a as (typeof DEFAULT_FIBER_SECTORS)[number]);
      const ib = DEFAULT_FIBER_SECTORS.indexOf(b as (typeof DEFAULT_FIBER_SECTORS)[number]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    return orderedNames.map((sectorName) => {
      const sectorPorts = grouped.get(sectorName) || [];
      const stats = sectorPorts
        .map((p) => ponUtilizationMap.get(p.id))
        .filter((item): item is PonUtilizationInfo => Boolean(item));

      const upCount = sectorPorts.filter((p) => p.status === 'Up').length;
      const downCount = sectorPorts.length - upCount;
      const totalOnus = stats.reduce((sum, s) => sum + s.totalOnuCount, 0);
      const activeOnus = stats.reduce((sum, s) => sum + s.activeOnuCount, 0);
      const aggregateMbps = Number(
        stats.reduce((sum, s) => sum + s.aggregateMbps, 0).toFixed(1)
      );
      const capacityMbps = stats.reduce(
        (sum, s) => (s.port.status === 'Up' ? sum + s.capacityMbps : sum),
        0
      );
      const utilizationPct =
        capacityMbps > 0
          ? Number(Math.min(100, (aggregateMbps / capacityMbps) * 100).toFixed(1))
          : 0;
      const failingOnuCount = stats.reduce((sum, s) => sum + s.failingCount, 0);
      const alertCount = stats.filter((s) => s.evalInfo.hasAlert).length;
      const worstCandidates = stats
        .map((s) => s.evalInfo.worstOnuRxDbm)
        .filter((v): v is number => v !== null);
      const worstRxDbm = worstCandidates.length > 0 ? Math.min(...worstCandidates) : null;
      const hasSelectedPort = sectorPorts.some((p) => p.id === selectedPortId);
      const portRangeLabel =
        sectorPorts.length === 1
          ? sectorPorts[0].label
          : `${sectorPorts[0]?.label || ''}–${sectorPorts[sectorPorts.length - 1]?.label || ''}`;

      return {
        sectorName,
        ports: sectorPorts,
        stats,
        upCount,
        downCount,
        totalOnus,
        activeOnus,
        aggregateMbps,
        capacityMbps,
        utilizationPct,
        failingOnuCount,
        alertCount,
        worstRxDbm,
        hasSelectedPort,
        portRangeLabel,
      };
    });
  }, [ponPorts, ponUtilizationMap, resolvedPortSectorMap, selectedPortId]);

  const anySectorExpanded = useMemo(
    () => fiberSectorGroups.some((g) => !collapsedSectors[g.sectorName]),
    [fiberSectorGroups, collapsedSectors]
  );

  const toggleSectorView = (enabled: boolean) => {
    setSectorViewEnabled(enabled);
    writeJsonStorage(SECTOR_VIEW_STORAGE_KEY, enabled);
    if (!enabled) setSectorEditorOpen(false);
  };

  const toggleSectorCollapsed = (sectorName: string) => {
    setCollapsedSectors((prev) => {
      const next = { ...prev, [sectorName]: !prev[sectorName] };
      writeJsonStorage(COLLAPSED_SECTORS_STORAGE_KEY, next);
      return next;
    });
  };

  const handleToggleAllSectors = () => {
    const nextCollapsedState = anySectorExpanded;
    const next: Record<string, boolean> = {};
    for (const g of fiberSectorGroups) {
      next[g.sectorName] = nextCollapsedState;
    }
    setCollapsedSectors(next);
    writeJsonStorage(COLLAPSED_SECTORS_STORAGE_KEY, next);
  };

  const handleAssignPortSector = (portId: string, sectorName: string) => {
    const clean = normalizeSectorName(sectorName);
    if (!clean) return;
    setSectorOverrides((prev) => {
      const next = { ...prev, [portId]: clean };
      writeJsonStorage(FIBER_SECTOR_STORAGE_KEY, next);
      return next;
    });
    // Expand destination sector automatically so user immediately sees moved port
    setCollapsedSectors((prev) => {
      if (!prev[clean]) return prev;
      const next = { ...prev, [clean]: false };
      writeJsonStorage(COLLAPSED_SECTORS_STORAGE_KEY, next);
      return next;
    });
  };

  const handleAddCustomSector = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeSectorName(newSectorInput);
    if (!clean) return;
    if (!availableSectorOptions.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      const nextCustom = [...customSectors, clean];
      setCustomSectors(nextCustom);
      writeJsonStorage(CUSTOM_SECTORS_STORAGE_KEY, nextCustom);
    }
    setNewSectorInput('');
  };

  const handleResetSectorAssignments = () => {
    setSectorOverrides({});
    setCollapsedSectors({});
    setCustomSectors([]);
    writeJsonStorage(FIBER_SECTOR_STORAGE_KEY, {});
    writeJsonStorage(COLLAPSED_SECTORS_STORAGE_KEY, {});
    writeJsonStorage(CUSTOM_SECTORS_STORAGE_KEY, []);
  };

  const renderPonHeatmapPort = (port: OltPort) => {
    const util = ponUtilizationMap.get(port.id);
    const tier: HeatTier = util?.tier || 'inactive';
    const rxTier: RxHeatTier = util?.rxTier || 'inactive';
    const heat = HEAT_STYLES[tier];
    const rxHeat = RX_HEAT_STYLES[rxTier];
    const pct = util?.utilizationPct ?? 0;
    const isSelected = selectedPortId === port.id;
    const isUp = port.status === 'Up';
    const isShutdown = port.status === 'Shutdown';
    const isUnavailable = port.status === 'Unavailable';

    const statusDimmed = highlightedStatus !== null && port.status !== highlightedStatus;
    const bwDimmed =
      overlayMode === 'bandwidth' &&
      highlightedHeatTier !== null &&
      tier !== highlightedHeatTier;
    const rxDimmed =
      overlayMode === 'rx-power' && highlightedRxTier !== null && rxTier !== highlightedRxTier;
    const dimmed = statusDimmed || bwDimmed || rxDimmed;

    let cageStyle = 'bg-[#1D1746] border-[#443C7A] hover:border-[#7B6FE0]';
    let iconStroke: string | undefined;
    let iconCore: string | undefined;
    let thermalFillClass = '';
    let thermalHeightPct = 0;

    if (overlayMode === 'rx-power') {
      if (isUnavailable) {
        cageStyle = 'bg-rose-500/20 border-rose-500/75';
        iconStroke = '#FB7185';
        iconCore = '#FDA4AF';
      } else {
        cageStyle = rxHeat.cageClass;
        iconStroke = rxHeat.strokeColor;
        iconCore = rxHeat.coreColor;
        thermalFillClass = rxHeat.thermalFillClass;
        if (util && util.totalOnuCount > 0) {
          const faultRatio =
            ((util.failingCount + util.marginalCount * 0.5) / util.totalOnuCount) * 100;
          thermalHeightPct =
            rxTier === 'optimal' ? 28 : Math.max(24, Math.min(100, Math.round(faultRatio)));
        }
      }
    } else if (overlayMode === 'bandwidth') {
      if (isUnavailable) {
        cageStyle = 'bg-rose-500/15 border-rose-500/60';
      } else if (isShutdown || !isUp) {
        cageStyle = HEAT_STYLES.inactive.cageClass;
      } else {
        cageStyle = heat.cageClass;
        iconStroke = heat.strokeColor;
        iconCore = heat.coreColor;
        thermalFillClass = heat.thermalFillClass;
        thermalHeightPct = Math.max(8, Math.round(pct));
      }
    } else {
      if (isUp) {
        cageStyle = 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.22)]';
      } else if (isShutdown) {
        cageStyle = 'bg-[#171236] border-[#352E60] opacity-70';
      } else if (isUnavailable) {
        cageStyle = 'bg-rose-500/15 border-rose-500/60';
      }
      if (isSelected) {
        cageStyle = 'bg-amber-500/20 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.3)]';
      }
    }

    const selectionRing =
      overlayMode !== 'off' && isSelected
        ? 'ring-2 ring-cyan-300 ring-offset-1 ring-offset-[#17123B]'
        : '';

    const hasThresholdAlert = Boolean(util?.evalInfo.hasAlert);
    const worstRx = util?.evalInfo.worstOnuRxDbm ?? null;

    const tooltipParts = [`${port.label} (${port.slotPort}) — ${port.status}`];
    if (util) {
      if (overlayMode === 'rx-power') {
        tooltipParts.push(
          `${util.totalOnuCount} ONUs · Failing: ${util.failingCount} · Marginal: ${util.marginalCount} · Worst Rx: ${
            worstRx !== null ? `${worstRx.toFixed(2)} dBm` : 'N/A'
          }`
        );
      } else {
        tooltipParts.push(`${pct.toFixed(1)}% (${util.aggregateMbps} / ${util.capacityMbps} Mbps)`);
      }
      if (hasThresholdAlert) {
        tooltipParts.push(`ALERT: ${util.evalInfo.alertSummary.join(', ')}`);
      }
    }

    const previewCells = util ? util.classifiedOnus.slice(0, 16) : [];
    const overflowCellCount = util ? Math.max(0, util.classifiedOnus.length - 16) : 0;

    return (
      <button
        key={port.id}
        type="button"
        onClick={() => onSelectPort(port.id)}
        onMouseEnter={() => setHoveredPonId(port.id)}
        onMouseLeave={() => setHoveredPonId(null)}
        onFocus={() => setHoveredPonId(port.id)}
        onBlur={() => setHoveredPonId(null)}
        title={tooltipParts.join(' · ')}
        className={`group flex flex-col items-center gap-1 transition-all duration-150 cursor-pointer focus-visible:outline-none ${
          dimmed ? 'opacity-25 scale-[0.97]' : 'opacity-100'
        }`}
      >
        <div className="relative">
          <div
            className={`relative w-[48px] h-[30px] rounded-[4px] border flex items-center justify-center overflow-hidden transition-all ${cageStyle} ${selectionRing} ${
              hasThresholdAlert ? 'ring-2 ring-rose-400/90' : ''
            }`}
          >
            {/* Bottom-up fill inside SFP cage when bandwidth or Rx Power overlay is active */}
            {overlayMode !== 'off' && thermalHeightPct > 0 && (
              <span
                className={`absolute inset-x-0 bottom-0 transition-all duration-300 ${thermalFillClass}`}
                style={{ height: `${thermalHeightPct}%` }}
                aria-hidden="true"
              />
            )}

            <FiberIcon
              active={isUp}
              selected={overlayMode === 'off' && isSelected}
              shutdown={isShutdown}
              strokeColor={iconStroke}
              coreColor={iconCore}
            />
          </div>

          {/* Visual Threshold Alert Icon Badge or Failing Rx Count */}
          {overlayMode === 'rx-power' && util && util.failingCount > 0 ? (
            <span
              title={`${util.failingCount} failing ONU line(s) on ${port.label}`}
              className="absolute -top-2 -right-2 min-w-4 h-4 px-1 rounded-full bg-rose-600 border border-rose-200 text-white font-mono text-[9px] font-bold flex items-center justify-center shadow-lg z-20 tabular-nums"
            >
              {util.failingCount}
            </span>
          ) : (
            hasThresholdAlert && (
              <span
                title={util?.evalInfo.alertSummary.join(' · ')}
                className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-rose-600 border border-rose-200 text-white flex items-center justify-center shadow-lg z-20"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
              </span>
            )
          )}
        </div>

        {/* Port Label */}
        <span
          className={`inline-flex items-center gap-0.5 text-[10.5px] font-mono tabular-nums tracking-tight leading-none ${
            hasThresholdAlert || (overlayMode === 'rx-power' && rxTier === 'failing')
              ? 'text-rose-300 font-semibold'
              : isSelected
              ? 'text-cyan-300 font-semibold'
              : overlayMode === 'rx-power'
              ? `${rxHeat.textClass} font-semibold`
              : overlayMode === 'bandwidth' && isUp
              ? `${heat.textClass} font-semibold`
              : isUp
              ? 'text-emerald-300 font-medium'
              : 'text-[#B5AFDA] group-hover:text-white'
          }`}
        >
          <span>{port.label}</span>
          {hasThresholdAlert && <BellRing className="w-2.5 h-2.5 text-rose-400" />}
        </span>

        {/* Bandwidth Heatmap Bar OR ONU Rx Power Micro-Cell Heatmap */}
        {overlayMode === 'bandwidth' && (
          <div className="w-[48px] flex flex-col items-center gap-0.5">
            <div className="w-full h-1.5 rounded-full bg-[#0F0A2B] border border-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  util?.evalInfo.mbpsExceeded ? 'bg-rose-500' : heat.barClass
                }`}
                style={{ width: `${isUp ? Math.max(4, Math.round(pct)) : 0}%` }}
              />
            </div>
            <span
              className={`text-[9.5px] font-mono tabular-nums leading-none font-semibold ${
                hasThresholdAlert ? 'text-rose-300' : heat.textClass
              }`}
            >
              {isUp ? `${Math.round(pct)}%` : 'OFF'}
            </span>
          </div>
        )}

        {overlayMode === 'rx-power' && (
          <div className="w-[54px] flex flex-col items-center gap-1">
            {/* Per-ONU Rx Power Micro-Heatmap Matrix (Worst ONUs first) */}
            {previewCells.length > 0 ? (
              <div
                className="w-full rounded bg-[#0E0929] border border-white/10 p-1 flex flex-wrap gap-[2px] justify-center"
                aria-label={`${port.label} ONU Rx Power cells`}
              >
                {previewCells.map((item) => (
                  <span
                    key={item.onu.id}
                    className={`w-[5px] h-[5px] rounded-[1px] ${ONU_BUCKET_CELL_CLASS[item.bucket]}`}
                  />
                ))}
                {overflowCellCount > 0 && (
                  <span className="text-[8px] font-mono text-[#9E97C8] leading-none">
                    +{overflowCellCount}
                  </span>
                )}
              </div>
            ) : (
              <div className="w-full h-2.5 rounded bg-[#0E0929] border border-white/10 flex items-center justify-center text-[8px] font-mono text-slate-500">
                0 ONU
              </div>
            )}

            <span
              className={`text-[9.5px] font-mono tabular-nums leading-none font-semibold ${rxHeat.textClass}`}
            >
              {util && util.criticalCount > 0 && worstRx === null
                ? `LOS×${util.criticalCount}`
                : worstRx !== null
                ? `${worstRx.toFixed(1)}dB`
                : util && util.totalOnuCount > 0
                ? `${util.failingCount} FAIL`
                : 'EMPTY'}
            </span>
          </div>
        )}
      </button>
    );
  };

  const renderPortButton = (port: OltPort) => {
    const isSelected = selectedPortId === port.id;
    const isUp = port.status === 'Up';
    const isShutdown = port.status === 'Shutdown';
    const isUnavailable = port.status === 'Unavailable';
    const dimmed = highlightedStatus !== null && port.status !== highlightedStatus;

    let borderBg = 'bg-[#1D1746] border-[#443C7A] hover:border-[#7B6FE0]';
    if (isUp) {
      borderBg = 'bg-emerald-500/20 border-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.22)]';
    }
    if (isShutdown) {
      borderBg = 'bg-[#171236] border-[#352E60] opacity-70';
    }
    if (isUnavailable) {
      borderBg = 'bg-rose-500/15 border-rose-500/60';
    }
    if (isSelected) {
      borderBg = 'bg-amber-500/20 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.3)]';
    }

    const uplinkInfo = uplinkSummaryById.get(port.id);
    const uplinkTooltipSuffix =
      uplinkInfo && uplinkInfo.isFiber
        ? ` · Tx ${
            uplinkInfo.txPowerDbm !== null
              ? `${uplinkInfo.txPowerDbm > 0 ? '+' : ''}${uplinkInfo.txPowerDbm.toFixed(2)} dBm`
              : '--'
          } / Rx ${
            uplinkInfo.rxPowerDbm !== null ? `${uplinkInfo.rxPowerDbm.toFixed(2)} dBm` : '--'
          } · Len ${uplinkInfo.lengthMeters > 0 ? `${uplinkInfo.lengthMeters}m` : 'Not Set'}`
        : '';

    return (
      <button
        key={port.id}
        type="button"
        onClick={() => onSelectPort(port.id)}
        title={`${port.label} (${port.slotPort}) — ${port.status} · ${port.speed}${uplinkTooltipSuffix}`}
        className={`group flex flex-col items-center gap-1 transition-all duration-150 cursor-pointer focus-visible:outline-none ${
          dimmed ? 'opacity-30' : 'opacity-100'
        }`}
      >
        <div
          className={`w-[34px] h-[28px] rounded-[3px] border flex items-center justify-center transition-colors ${borderBg}`}
        >
          {port.media === 'Fiber' ? (
            <FiberIcon active={isUp} selected={isSelected} shutdown={isShutdown} />
          ) : (
            <CopperRj45Icon active={isUp} selected={isSelected} shutdown={isShutdown} />
          )}
        </div>
        <span
          className={`text-[10.5px] font-mono tabular-nums tracking-tight ${
            isSelected
              ? 'text-amber-300 font-semibold'
              : isUp
              ? 'text-emerald-300 font-medium'
              : 'text-[#B5AFDA] group-hover:text-white'
          }`}
        >
          {port.label}
        </span>
      </button>
    );
  };

  return (
    <section
      aria-label="FD1204S-B0 4-Port Hardware Chassis"
      className="w-full rounded-xl bg-[#16103C] border border-[#2C2366] px-4 py-4 lg:px-6 lg:py-5 space-y-3"
    >
      {/* Visual Threshold Alert Notification Banner (User-Defined dBm & Mbps Limits) */}
      {thresholdBreachedPons.length > 0 && (
        <div
          role="alert"
          className="rounded-lg bg-rose-500/15 border border-rose-400/55 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-rose-100">
            <BellRing className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="font-semibold text-rose-200">
              PON Threshold Alert ({thresholdBreachedPons.length} Port
              {thresholdBreachedPons.length > 1 ? 's' : ''}):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {thresholdBreachedPons.map((item) => (
                <button
                  key={item.port.id}
                  type="button"
                  onClick={() => onSelectPort(item.port.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600/35 hover:bg-rose-600/55 border border-rose-400/50 font-mono text-[11px] text-white cursor-pointer"
                >
                  <AlertTriangle className="w-3 h-3 text-amber-300" />
                  <span>
                    {item.port.label}: {item.evalInfo.alertSummary.join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {onOpenStatisticsThresholds && (
            <button
              type="button"
              onClick={onOpenStatisticsThresholds}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#181242] hover:bg-[#231C5A] text-cyan-200 border border-[#3E3394] text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Sliders className="w-3 h-3" />
              <span>Edit Thresholds</span>
            </button>
          )}
        </div>
      )}

      {/* Top Chassis Control & Overlay Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {overlayMode === 'rx-power' ? (
            <>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Signal
                  className={`w-4 h-4 ${
                    failingRxPons.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                />
                <span>ONU Rx Power Heatmap</span>
              </div>

              {failingRxPons.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onSelectPort(failingRxPons[0].port.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/20 text-rose-200 border border-rose-400/50 hover:bg-rose-500/30 cursor-pointer whitespace-nowrap"
                >
                  <AlertTriangle className="w-3 h-3 text-rose-300" />
                  <span className="font-mono tabular-nums">
                    {totalFailingOnus} Failing Line{totalFailingOnus !== 1 ? 's' : ''} (
                    {failingRxPons.map((p) => p.port.label).join(', ')})
                  </span>
                </button>
              ) : marginalRxPons.length > 0 ? (
                <span className="text-[11px] font-medium text-amber-200 font-mono tabular-nums">
                  {marginalRxPons.length} Marginal Slot (
                  {marginalRxPons.map((m) => m.port.label).join(', ')})
                </span>
              ) : onus.length > 0 ? (
                <span className="text-[11px] font-medium text-emerald-300">
                  All Optical Lines Healthy ({'>='} {thresholds.defaultMinRxDbm} dBm)
                </span>
              ) : (
                <span className="text-[11px] text-[#9E97C8]">
                  Sync OLT to inspect live ONU Rx dBm per slot
                </span>
              )}
            </>
          ) : overlayMode === 'bandwidth' ? (
            <>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Flame
                  className={`w-4 h-4 ${
                    congestedPons.length > 0 || thresholdBreachedPons.length > 0
                      ? 'text-rose-400'
                      : 'text-emerald-400'
                  }`}
                />
                <span>PON Bandwidth Heatmap</span>
              </div>

              {congestedPons.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onSelectPort(congestedPons[0].port.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/20 text-rose-200 border border-rose-400/50 hover:bg-rose-500/30 cursor-pointer whitespace-nowrap"
                >
                  <AlertTriangle className="w-3 h-3 text-rose-300" />
                  <span className="font-mono tabular-nums">
                    {congestedPons.length} Congested ({'>'}80%):{' '}
                    {congestedPons
                      .map((c) => `${c.port.label} ${c.utilizationPct.toFixed(0)}%`)
                      .join(', ')}
                  </span>
                </button>
              ) : moderatePons.length > 0 ? (
                <span className="text-[11px] font-medium text-yellow-200">
                  {moderatePons.length} Moderate Segment (
                  {moderatePons.map((m) => m.port.label).join(', ')})
                </span>
              ) : (
                <span className="text-[11px] font-medium text-emerald-300">
                  All PON Segments Normal ({'<'}50%)
                </span>
              )}
            </>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Activity className="w-4 h-4 text-cyan-300" />
              <span>Hardware Chassis View</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenPortInsights && (
            <button
              type="button"
              onClick={() => onOpenPortInsights()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/50 text-cyan-200 cursor-pointer whitespace-nowrap shrink-0"
              title="Open OLT Uplink Port Insights (Ping, Throughput & Optical Power)"
            >
              <Network className="w-3 h-3" />
              <span>Port Insights</span>
            </button>
          )}
          {onOpenStatisticsThresholds && (
            <button
              type="button"
              onClick={onOpenStatisticsThresholds}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#120D33] border border-[#332A73] text-cyan-200 hover:border-cyan-400/60 cursor-pointer whitespace-nowrap shrink-0"
              title="Configure PON dBm & Mbps alert thresholds in Statistics"
            >
              <Sliders className="w-3 h-3" />
              <span className="font-mono tabular-nums">
                Limits: {thresholds.defaultMaxMbps}M / {thresholds.defaultMinRxDbm}dBm
              </span>
            </button>
          )}

          {/* Contextual Interactive Heatmap Legend */}
          {overlayMode === 'bandwidth' && (
            <div className="flex items-center gap-1.5 text-[11px]">
              {(['normal', 'moderate', 'congested'] as const).map((tierKey) => {
                const info = HEAT_STYLES[tierKey];
                const isTierActive = highlightedHeatTier === tierKey;
                return (
                  <button
                    key={tierKey}
                    type="button"
                    onClick={() => setHighlightedHeatTier(isTierActive ? null : tierKey)}
                    title={`Filter chassis PON ports: ${info.label} (${info.range})`}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isTierActive
                        ? info.badgeClass
                        : 'bg-[#120D33] border-[#2C2366] text-[#C4BEE6] hover:border-[#493D99] hover:text-white'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-sm border ${info.swatchClass}`} />
                    <span className="font-mono text-[10.5px] tabular-nums">{info.range}</span>
                    <span className="hidden sm:inline text-[10.5px] opacity-85">{info.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {overlayMode === 'rx-power' && (
            <div className="flex items-center gap-1.5 text-[11px]">
              {(
                [
                  { key: 'optimal', range: `>= ${thresholds.defaultMinRxDbm + 2}dBm` },
                  {
                    key: 'marginal',
                    range: `${thresholds.defaultMinRxDbm}..${thresholds.defaultMinRxDbm + 2}`,
                  },
                  { key: 'failing', range: `< ${thresholds.defaultMinRxDbm} / LOS` },
                ] as const
              ).map(({ key, range }) => {
                const info = RX_HEAT_STYLES[key];
                const isTierActive = highlightedRxTier === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setHighlightedRxTier(isTierActive ? null : key)}
                    title={`Filter chassis PON ports by ONU Rx tier: ${info.label} (${range})`}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isTierActive
                        ? info.badgeClass
                        : 'bg-[#120D33] border-[#2C2366] text-[#C4BEE6] hover:border-[#493D99] hover:text-white'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-sm border ${info.swatchClass}`} />
                    <span className="font-mono text-[10.5px] tabular-nums">{range}</span>
                    <span className="hidden sm:inline text-[10.5px] opacity-85">{info.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Segmented Fiber Sectors View Toggle + Collapse/Assign Controls */}
          <div
            role="group"
            aria-label="Chassis PON Port Layout Mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#110C2E] border border-[#332A73]"
          >
            <button
              type="button"
              onClick={() => toggleSectorView(true)}
              aria-pressed={sectorViewEnabled}
              title="Group PON ports into collapsible Fiber Sectors"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                sectorViewEnabled
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-[#A8A1D1] hover:text-white'
              }`}
            >
              <FolderTree className="w-3 h-3" />
              <span>Fiber Sectors</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSectorView(false)}
              aria-pressed={!sectorViewEnabled}
              title="Show all PON ports in a flat horizontal row"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !sectorViewEnabled
                  ? 'bg-[#292066] text-white'
                  : 'text-[#A8A1D1] hover:text-white'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>Flat</span>
            </button>
          </div>

          {sectorViewEnabled && fiberSectorGroups.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleToggleAllSectors}
                title={anySectorExpanded ? 'Collapse all Fiber Sectors' : 'Expand all Fiber Sectors'}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#120D33] border border-[#332A73] text-[#D7D2F4] hover:border-indigo-400/60 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                {anySectorExpanded ? (
                  <ChevronRight className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
                <span>{anySectorExpanded ? 'Collapse All' : 'Expand All'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSectorEditorOpen((prev) => !prev)}
                aria-expanded={sectorEditorOpen}
                title="Assign PON ports to North, South, East, West, or custom Fiber Sectors"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  sectorEditorOpen
                    ? 'bg-indigo-600/30 border-indigo-400 text-white'
                    : 'bg-[#120D33] border-[#332A73] text-[#C4BEE6] hover:border-indigo-400/60 hover:text-white'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>Assign Sectors</span>
              </button>
            </>
          )}

          {/* Segmented Overlay Mode Toggle: Bandwidth | Rx Power | Off */}
          <div
            role="group"
            aria-label="Chassis Slot Heatmap Overlay"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#110C2E] border border-[#332A73]"
          >
            <button
              type="button"
              onClick={() => handleChangeOverlayMode('bandwidth')}
              aria-pressed={overlayMode === 'bandwidth'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                overlayMode === 'bandwidth'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-[#A8A1D1] hover:text-white'
              }`}
            >
              <Flame className="w-3 h-3" />
              <span>Bandwidth</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeOverlayMode('rx-power')}
              aria-pressed={overlayMode === 'rx-power'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                overlayMode === 'rx-power'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'text-[#A8A1D1] hover:text-white'
              }`}
            >
              <Signal className="w-3 h-3" />
              <span>Rx Power</span>
              {totalFailingOnus > 0 && (
                <span className="font-mono text-[10px] tabular-nums opacity-90">
                  ({totalFailingOnus})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleChangeOverlayMode('off')}
              aria-pressed={overlayMode === 'off'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                overlayMode === 'off'
                  ? 'bg-[#292066] text-white'
                  : 'text-[#A8A1D1] hover:text-white'
              }`}
            >
              <EyeOff className="w-3 h-3" />
              <span>Off</span>
            </button>
          </div>
        </div>
      </div>

      {/* Inline Fiber Sector Assignment & Custom Sector Manager */}
      {sectorViewEnabled && sectorEditorOpen && (
        <div className="rounded-lg bg-[#120D34] border border-[#342A75] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-white">
                Fiber Sector Port Grouping
              </h3>
              <p className="text-[11px] text-[#9E97C8]">
                Group PON ports by geographical feeder direction or distribution sector to keep high-density OLT views organized.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={handleAddCustomSector} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newSectorInput}
                  onChange={(e) => setNewSectorInput(e.target.value)}
                  placeholder="New sector (e.g. West)"
                  maxLength={32}
                  aria-label="New Fiber Sector name"
                  className="px-2.5 py-1 rounded-md bg-[#0C0824] border border-[#382E7B] text-xs text-white placeholder-[#7A72A8] focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Sector</span>
                </button>
              </form>
              <button
                type="button"
                onClick={handleResetSectorAssignments}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#181242] hover:bg-[#231B5E] border border-[#382E7B] text-xs text-[#C7C1EA] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {ponPorts.map((port) => {
              const currentSector = resolvedPortSectorMap.get(port.id) || 'North';
              return (
                <label
                  key={port.id}
                  className="flex-[1_1_140px] min-w-[136px] flex flex-col gap-1 rounded-md bg-[#181242] border border-[#2F266B] px-2.5 py-1.5"
                >
                  <span className="text-[11px] font-mono font-semibold text-white tabular-nums">
                    {port.label} <span className="text-[#8E86BD] font-normal">({port.slotPort})</span>
                  </span>
                  <select
                    value={currentSector}
                    onChange={(e) => handleAssignPortSector(port.id, e.target.value)}
                    aria-label={`Fiber Sector for ${port.label}`}
                    className="w-full rounded bg-[#0E0A29] border border-[#3B3180] px-1.5 py-1 text-[11px] text-cyan-200 focus:outline-none focus:border-cyan-400 cursor-pointer"
                  >
                    {availableSectorOptions.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-5">
        {/* 3D Metallic Rackmount Chassis Frame (Horizontal scroll on narrow mobile screens) */}
        <div className="flex-1 min-w-0">
          <div className="sm:hidden flex items-center justify-between text-[10px] font-mono text-[#8E87B8] mb-1.5 px-0.5">
            <span>Chassis Front Panel ({systemInfo.model})</span>
            <span>Swipe ↔</span>
          </div>
          <div className="overflow-x-auto pb-1.5 -mx-1 px-1">
            <div className="preserve-dark-surface w-full min-w-[620px] sm:min-w-0">
              {/* Top 3D Perspective Bevel */}
              <div
                className="h-3.5 mx-2 rounded-t-sm"
                style={{
                  background: 'linear-gradient(180deg, #2B2464 0%, #201A50 100%)',
                  clipPath: 'polygon(1.2% 0%, 98.8% 0%, 100% 100%, 0% 100%)',
                }}
              />

              {/* Main Rack Faceplate */}
              <div className="rounded-[4px] bg-gradient-to-b from-[#231D54] via-[#1C1647] to-[#17123B] border border-[#393077] px-3.5 sm:px-5 py-3.5 shadow-inner">
                <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-4">
                {/* Left: Model Label + PON Ports (Grouped by Fiber Sectors or Flat) */}
                <div className="flex-1 flex flex-col gap-2.5 min-w-[min(100%,260px)]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[13px] font-semibold tracking-wide text-[#D7D2F4]">
                      {systemInfo.model} ({ponPorts.length}-PON)
                    </span>
                    <span className="text-[11px] font-mono text-[#8A82BA] tabular-nums">
                      {systemInfo.hostname} · SN: {systemInfo.serialNumber}
                      {sectorViewEnabled && ` · ${fiberSectorGroups.length} Sectors`}
                    </span>
                  </div>

                  {sectorViewEnabled ? (
                    <div className="flex flex-wrap items-start gap-2.5">
                      {fiberSectorGroups.map((group) => {
                        const isCollapsed = Boolean(collapsedSectors[group.sectorName]);
                        const hasIssue = group.alertCount > 0 || group.failingOnuCount > 0;
                        return (
                          <div
                            key={group.sectorName}
                            className={`rounded-md border transition-colors ${
                              hasIssue
                                ? 'bg-rose-950/25 border-rose-400/55'
                                : group.hasSelectedPort
                                ? 'bg-[#191348] border-cyan-400/55'
                                : 'bg-[#140F38]/90 border-[#33296E]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSectorCollapsed(group.sectorName)}
                              aria-expanded={!isCollapsed}
                              title={
                                isCollapsed
                                  ? `Expand ${group.sectorName} Fiber Sector (${group.portRangeLabel})`
                                  : `Collapse ${group.sectorName} Fiber Sector`
                              }
                              className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 text-left cursor-pointer hover:bg-white/5 rounded-t-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {isCollapsed ? (
                                  <ChevronRight className="w-3.5 h-3.5 text-[#A8A1D1] shrink-0" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                                )}
                                <span className="text-[11.5px] font-semibold text-white whitespace-nowrap">
                                  {group.sectorName}
                                </span>
                                <span className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums whitespace-nowrap">
                                  {group.ports.length}P · {group.upCount}/{group.ports.length} Up
                                </span>
                              </div>

                              {hasIssue && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-rose-300 tabular-nums shrink-0">
                                  <AlertTriangle className="w-3 h-3 text-rose-400" />
                                  <span>
                                    {group.alertCount > 0
                                      ? `${group.alertCount} Alert`
                                      : `${group.failingOnuCount} Fail`}
                                  </span>
                                </span>
                              )}
                            </button>

                            {isCollapsed ? (
                              <button
                                type="button"
                                onClick={() => toggleSectorCollapsed(group.sectorName)}
                                className="w-full px-2.5 pb-2 pt-0.5 text-left flex items-center justify-between gap-3 text-[10.5px] font-mono text-[#B5AFDA] hover:text-white cursor-pointer tabular-nums"
                              >
                                <span>{group.portRangeLabel}</span>
                                <span className="text-[#8E86BD]">
                                  {group.totalOnus} ONUs ·{' '}
                                  {overlayMode === 'rx-power'
                                    ? group.worstRxDbm !== null
                                      ? `Min ${group.worstRxDbm.toFixed(1)}dBm`
                                      : 'No Rx'
                                    : `${group.utilizationPct.toFixed(0)}%`}
                                </span>
                              </button>
                            ) : (
                              <div className="px-2.5 pb-2.5 pt-1 flex flex-wrap items-start gap-2.5 border-t border-white/5">
                                {group.ports.map(renderPonHeatmapPort)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start gap-2.5">
                      {ponPorts.map(renderPonHeatmapPort)}
                    </div>
                  )}
                </div>

                {/* Middle: GE1-GE4 (Copper) + GE1-GE4 (SFP Combo) */}
                <div className="flex flex-wrap items-center gap-2 pb-1">
                  <div className="flex items-center gap-1.5">
                    {geCopperPorts.map(renderPortButton)}
                  </div>
                  <div className="hidden sm:block w-[1px] h-8 bg-[#342B70] mx-0.5 self-start mt-0.5" />
                  <div className="flex items-center gap-1.5">
                    {geSfpPorts.map(renderPortButton)}
                  </div>
                </div>

                {/* Right: CONSOLE (above MGMT), XGE1-XGE2, MGMT, and Chassis LEDs */}
                <div className="flex flex-wrap items-end gap-4 sm:gap-5 pb-1">
                  <div className="flex flex-col items-end gap-2">
                    {/* Console above MGMT */}
                    {consolePort && (
                      <div className="flex flex-col items-center">
                        <span className="text-[9.5px] font-mono text-[#9E97C8] mb-0.5">
                          CONSOLE
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectPort(consolePort.id)}
                          title="CONSOLE RS232 Port"
                          className={`w-[34px] h-[26px] rounded-[3px] border flex items-center justify-center cursor-pointer transition-colors ${
                            selectedPortId === consolePort.id
                              ? 'bg-amber-500/20 border-amber-400'
                              : 'bg-[#1D1746] border-[#443C7A] hover:border-[#7B6FE0]'
                          }`}
                        >
                          <CopperRj45Icon selected={selectedPortId === consolePort.id} />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      {xgePorts.map(renderPortButton)}
                      {mgmtPort && renderPortButton(mgmtPort)}
                    </div>
                  </div>

                  {/* Status LEDs */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 pb-1 text-[9.5px] font-mono text-[#A8A1D1]">
                    <div
                      className="flex flex-col items-center gap-0.5"
                      title={`PWR1: ${
                        typeof systemInfo.psuVoltages?.[0] === 'number'
                          ? `${systemInfo.psuVoltages[0].toFixed(2)}V`
                          : systemInfo.powerState
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          systemInfo.powerState === 'Fault'
                            ? 'bg-rose-400 shadow-[0_0_6px_#FB7185]'
                            : 'bg-emerald-400 shadow-[0_0_6px_#34D399]'
                        }`}
                      />
                      <span>PWR1</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34D399]" />
                      <span>SYS</span>
                    </div>
                    <div
                      className="flex flex-col items-center gap-0.5"
                      title={`PWR2: ${
                        systemInfo.powerCount >= 2
                          ? typeof systemInfo.psuVoltages?.[1] === 'number'
                            ? `${systemInfo.psuVoltages[1].toFixed(2)}V`
                            : systemInfo.powerState
                          : 'Not Installed'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          systemInfo.powerCount < 2
                            ? 'bg-slate-600'
                            : systemInfo.powerState === 'Fault'
                            ? 'bg-amber-400 shadow-[0_0_6px_#FBBF24]'
                            : 'bg-emerald-400 shadow-[0_0_6px_#34D399]'
                        }`}
                      />
                      <span>PWR2</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          hasActiveAlarms
                            ? 'bg-amber-400 shadow-[0_0_6px_#FBBF24]'
                            : 'bg-slate-600'
                        }`}
                      />
                      <span>ALM</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5" title={batteryTelemetry.ledTitle}>
                      <span className={`w-2 h-2 rounded-full ${batteryTelemetry.ledClass}`} />
                      <span>BBU</span>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34D399]" />
                      <span>MGMT</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* Far-right Interactive Port Legend */}
        <div className="flex xl:flex-col flex-wrap gap-x-4 gap-y-1.5 xl:w-32 shrink-0 text-[11px] text-[#B8B2DC]">
          <button
            type="button"
            onClick={() =>
              onToggleLegendStatus(highlightedStatus === 'Unavailable' ? null : 'Unavailable')
            }
            className={`flex items-center gap-2 text-left hover:text-white cursor-pointer ${
              highlightedStatus === 'Unavailable' ? 'text-rose-300 font-semibold' : ''
            }`}
          >
            <span className="w-4 h-3.5 rounded-[2px] border border-rose-500/70 bg-rose-500/15 flex items-center justify-center text-[9px] text-rose-400">
              ×
            </span>
            <span>Unavailable</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="w-4 h-3.5 rounded-[2px] border border-cyan-300 bg-cyan-500/20" />
            <span>Selected</span>
          </div>

          <button
            type="button"
            onClick={() => onToggleLegendStatus(highlightedStatus === 'Down' ? null : 'Down')}
            className={`flex items-center gap-2 text-left hover:text-white cursor-pointer ${
              highlightedStatus === 'Down' ? 'text-white font-semibold' : ''
            }`}
          >
            <span className="w-4 h-3.5 rounded-[2px] border border-[#4D4488] bg-[#1D1746]" />
            <span>Down</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleLegendStatus(highlightedStatus === 'Up' ? null : 'Up')}
            className={`flex items-center gap-2 text-left hover:text-white cursor-pointer ${
              highlightedStatus === 'Up' ? 'text-emerald-300 font-semibold' : ''
            }`}
          >
            <span className="w-4 h-3.5 rounded-[2px] border border-emerald-400 bg-emerald-500/25" />
            <span>Up</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onToggleLegendStatus(highlightedStatus === 'Shutdown' ? null : 'Shutdown')
            }
            className={`flex items-center gap-2 text-left hover:text-white cursor-pointer ${
              highlightedStatus === 'Shutdown' ? 'text-slate-300 font-semibold' : ''
            }`}
          >
            <span className="w-4 h-3.5 rounded-[2px] border border-[#383166] bg-[#161235] opacity-70" />
            <span>Shutdown</span>
          </button>

          <div className="flex items-center gap-2 text-[#9B94C4]">
            <CopperRj45Icon />
            <span>Copper</span>
          </div>

          <div className="flex items-center gap-2 text-[#9B94C4]">
            <FiberIcon />
            <span>Fiber</span>
          </div>
        </div>
      </div>

      {/* Hardware Health Telemetry + Internal Battery / UPS Voltage Monitor */}
      <div className="rounded-lg bg-[#120D33]/95 border border-[#2B2263] overflow-hidden">
        <button
          type="button"
          onClick={() => setHealthTelemetryExpanded((prev) => !prev)}
          aria-expanded={healthTelemetryExpanded}
          className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#16103C] hover:bg-[#1C154A] border-b border-[#261E59] text-left cursor-pointer transition-colors"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {healthTelemetryExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[#A69FD1] shrink-0" />
            )}
            <Thermometer className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="font-semibold text-white">Hardware Health Telemetry</span>
            <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
              Temp {systemInfo.temperatureC > 0 ? `${systemInfo.temperatureC.toFixed(1)}°C` : '—'}
              {' · '}
              PSU {systemInfo.powerState}
              {' · '}
              Fans {systemInfo.fanState}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
            {batteryTelemetry.isLowBatteryCharge && (
              <span
                role="status"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-rose-500/20 border-rose-400/70 text-rose-200 font-semibold"
              >
                <AlertTriangle className="w-3 h-3 text-rose-300 shrink-0" />
                <span>Low Battery Warning ({batteryTelemetry.chargePct}%)</span>
              </span>
            )}
            {batteryTelemetry.available ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border ${
                  batteryTelemetry.severity === 'critical' || batteryTelemetry.isLowBatteryCharge
                    ? 'bg-rose-500/15 border-rose-500/50 text-rose-200'
                    : batteryTelemetry.severity === 'warning'
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                    : 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                }`}
              >
                {batteryTelemetry.severity === 'critical' ||
                batteryTelemetry.severity === 'warning' ||
                batteryTelemetry.isLowBatteryCharge ? (
                  <BatteryWarning className="w-3 h-3" />
                ) : (
                  <BatteryCharging className="w-3 h-3" />
                )}
                <span>
                  Bat {batteryTelemetry.chargePct !== null ? `${batteryTelemetry.chargePct}%` : '—'}
                  {' · '}
                  In {batteryTelemetry.inputVoltageV !== null ? `${batteryTelemetry.inputVoltageV.toFixed(1)}V` : '—'}
                  {' · '}
                  UPS {batteryTelemetry.upsInputState}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#32296B] bg-[#181242] text-[#8F88BA]">
                <BatteryWarning className="w-3 h-3" />
                <span>BBU/UPS Not Reported</span>
              </span>
            )}
          </div>
        </button>

        {healthTelemetryExpanded && (
          <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-stretch">
            {/* Chassis Thermal & Compute */}
            <div className="xl:col-span-3 rounded-md bg-[#181242] border border-[#2C2366] p-3 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#C8C2EB]">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Cpu className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span>Thermal &amp; Compute</span>
                </span>
                <span
                  className={`font-mono text-[10.5px] tabular-nums whitespace-nowrap ${
                    systemInfo.temperatureC >= 65
                      ? 'text-rose-300'
                      : systemInfo.temperatureC >= 55
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {systemInfo.temperatureC > 0 ? `${systemInfo.temperatureC.toFixed(1)}°C` : '—'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#8E87B8]">CPU Load</div>
                  <div className="text-sm font-semibold text-white">{systemInfo.cpuPercent}%</div>
                </div>
                <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#8E87B8]">Memory</div>
                  <div className="text-sm font-semibold text-white">{systemInfo.memoryPercent}%</div>
                </div>
              </div>
              <div className="text-[10px] font-mono text-[#8E87B8] tabular-nums">
                Free RAM: {systemInfo.memoryFreeMb} MB / {systemInfo.memoryTotalMb} MB
              </div>
            </div>

            {/* PSU Voltage Rails & Fans */}
            <div className="xl:col-span-3 rounded-md bg-[#181242] border border-[#2C2366] p-3 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#C8C2EB]">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>PSU Rails &amp; Cooling</span>
                </span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded border whitespace-nowrap ${
                    systemInfo.powerState === 'Work' && systemInfo.fanState === 'Work'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                  }`}
                >
                  {systemInfo.powerState === 'Work' && systemInfo.fanState === 'Work'
                    ? 'Healthy'
                    : 'Fault'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#8E87B8]">
                    PSU ({systemInfo.powerCount}x)
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5 break-words">
                    {systemInfo.psuVoltages && systemInfo.psuVoltages.length > 0
                      ? systemInfo.psuVoltages.map((v) => `${v.toFixed(2)}V`).join(' · ')
                      : '—'}
                  </div>
                </div>
                <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#8E87B8] inline-flex items-center gap-1">
                    <Fan className="w-2.5 h-2.5 text-cyan-300" />
                    <span>Fans ({systemInfo.fanCount}x)</span>
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5">
                    {systemInfo.fanRpm && systemInfo.fanRpm.length > 0
                      ? `${Math.round(
                          systemInfo.fanRpm.reduce((a, b) => a + b, 0) / systemInfo.fanRpm.length
                        )} RPM`
                      : '—'}
                  </div>
                </div>
              </div>
              <div className="text-[10px] font-mono text-[#8E87B8] tabular-nums">
                Fan Array:{' '}
                {systemInfo.fanRpm && systemInfo.fanRpm.length > 0
                  ? systemInfo.fanRpm.map((r, i) => `F${i + 1} ${r}`).join(' · ')
                  : 'Not reported'}
              </div>
            </div>

            {/* Internal Battery Charge, Input Voltage & UPS Status */}
            <div className="md:col-span-2 xl:col-span-6 rounded-md bg-[#181242] border border-[#2C2366] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C8C2EB]">
                  {batteryTelemetry.severity === 'critical' ||
                  batteryTelemetry.severity === 'warning' ||
                  batteryTelemetry.isLowBatteryCharge ? (
                    <BatteryWarning className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  ) : (
                    <BatteryCharging className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  )}
                  <span>Battery Charge, Input Voltage &amp; UPS Status</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  {batteryTelemetry.isLowBatteryCharge && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border bg-rose-500/20 border-rose-400/65 text-rose-200 font-semibold whitespace-nowrap">
                      <AlertTriangle className="w-3 h-3 text-rose-300" />
                      <span>Health Warning (&lt;20%)</span>
                    </span>
                  )}
                  <span
                    className={`px-1.5 py-0.5 rounded border whitespace-nowrap ${
                      batteryTelemetry.severity === 'critical' || batteryTelemetry.isLowBatteryCharge
                        ? 'bg-rose-500/15 border-rose-500/50 text-rose-200'
                        : batteryTelemetry.severity === 'warning'
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : batteryTelemetry.severity === 'optimal'
                        ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                        : 'bg-[#120D33] border-[#332A73] text-[#8F88BA]'
                    }`}
                  >
                    {batteryTelemetry.statusLabel}
                  </span>
                  {batteryTelemetry.available && (
                    <span className="px-1.5 py-0.5 rounded border border-[#332A73] bg-[#120D33] text-[#B8B2DC] whitespace-nowrap">
                      UPS: {batteryTelemetry.upsInputState}
                    </span>
                  )}
                </div>
              </div>

              {batteryTelemetry.available ? (
                <div className="space-y-2">
                  {/* Unified 3-Metric Strip: Charge Level, Input Voltage, UPS Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                    <div
                      className={`rounded border px-2.5 py-1.5 ${
                        batteryTelemetry.isLowBatteryCharge
                          ? 'bg-rose-500/12 border-rose-400/55'
                          : 'bg-[#110C30] border-[#251D58]'
                      }`}
                    >
                      <div className="text-[10px] text-[#8E87B8]">Battery Charge</div>
                      <div
                        className={`text-sm font-semibold ${
                          batteryTelemetry.isLowBatteryCharge
                            ? 'text-rose-300'
                            : batteryTelemetry.chargePct !== null && batteryTelemetry.chargePct < 45
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {batteryTelemetry.chargePct !== null ? `${batteryTelemetry.chargePct}%` : '—'}
                      </div>
                    </div>
                    <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#8E87B8]">Input Voltage</div>
                      <div className="text-sm font-semibold text-cyan-200">
                        {batteryTelemetry.inputVoltageV !== null
                          ? `${batteryTelemetry.inputVoltageV.toFixed(2)} V`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded bg-[#110C30] border border-[#251D58] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#8E87B8]">UPS Status</div>
                      <div
                        className={`text-xs font-semibold truncate mt-0.5 ${
                          batteryTelemetry.upsInputState === 'Battery Backup' ||
                          batteryTelemetry.upsInputState === 'Bypass'
                            ? 'text-amber-300'
                            : batteryTelemetry.upsInputState === 'AC Normal'
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {batteryTelemetry.upsInputState}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    {(batteryTelemetry.batteryRail || batteryTelemetry.chargePct !== null) && (
                      <div className="flex-[1_1_250px] min-w-[min(100%,230px)] rounded bg-[#110C30] border border-[#251D58] px-3 py-2 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                          <span className="text-[#9E97C8]">Internal Battery Bank</span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#1B1547] border border-[#352B75] text-cyan-200 whitespace-nowrap">
                            {batteryTelemetry.batteryRail
                              ? `${batteryTelemetry.batteryRail.nominalLabel} · ${batteryTelemetry.batteryState}`
                              : batteryTelemetry.batteryState}
                          </span>
                        </div>

                        {/* Radial Gauge Chart Display */}
                        <div className="flex flex-wrap items-center gap-3 py-1">
                          <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                            <svg className="w-16 h-16 transform -rotate-90" viewBox="0 0 36 36">
                              <path
                                className="text-[#1C1647]"
                                strokeWidth="3.5"
                                stroke="currentColor"
                                fill="none"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                              />
                              <path
                                className={`transition-all duration-500 ${
                                  batteryTelemetry.isLowBatteryCharge ||
                                  batteryTelemetry.severity === 'critical'
                                    ? 'text-rose-400'
                                    : batteryTelemetry.severity === 'warning'
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                                }`}
                                strokeDasharray={`${batteryTelemetry.chargePct ?? 0}, 100`}
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                stroke="currentColor"
                                fill="none"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center font-mono">
                              <span
                                className={`text-xs font-bold tabular-nums ${
                                  batteryTelemetry.isLowBatteryCharge ? 'text-rose-300' : 'text-white'
                                }`}
                              >
                                {batteryTelemetry.chargePct !== null
                                  ? `${batteryTelemetry.chargePct}%`
                                  : '—'}
                              </span>
                              <span className="text-[9px] text-[#8E87B8] leading-none">SoC</span>
                            </div>
                          </div>

                          <div className="flex-1 min-w-[160px] space-y-1 font-mono tabular-nums">
                            <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                              <span
                                className={`text-base font-bold ${
                                  batteryTelemetry.batteryRail?.severity === 'critical'
                                    ? 'text-rose-300'
                                    : batteryTelemetry.batteryRail?.severity === 'warning'
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                                }`}
                              >
                                {batteryTelemetry.batteryRail
                                  ? `${batteryTelemetry.batteryRail.voltageV.toFixed(2)} V`
                                  : '—'}
                              </span>
                              {batteryTelemetry.chargePct !== null && (
                                <span className="text-[10px] text-cyan-300 font-semibold bg-cyan-950/40 px-1.5 py-0.5 rounded border border-cyan-800/50 whitespace-nowrap">
                                  ~{Math.round((batteryTelemetry.chargePct / 100) * 340)} min runtime
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[#9E97C8] truncate">
                              Est. UPS Backup @ 42W Chassis Load
                            </div>
                          </div>
                        </div>

                        {batteryTelemetry.batteryRail && (
                          <>
                            <div className="h-1.5 rounded-full bg-[#1C1647] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  batteryTelemetry.batteryRail.severity === 'critical'
                                    ? 'bg-rose-400'
                                    : batteryTelemetry.batteryRail.severity === 'warning'
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                                }`}
                                style={{ width: `${batteryTelemetry.batteryRail.fillPct}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[9.5px] font-mono text-[#7C75A6] tabular-nums">
                              <span>Min {batteryTelemetry.batteryRail.minV.toFixed(1)}V</span>
                              <span>Warn &lt;{batteryTelemetry.batteryRail.warnBelowV.toFixed(1)}V</span>
                              <span>Max {batteryTelemetry.batteryRail.maxV.toFixed(1)}V</span>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {batteryTelemetry.upsRail && (
                      <div className="flex-[1_1_220px] min-w-[min(100%,210px)] rounded bg-[#110C30] border border-[#251D58] px-3 py-2 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                          <span className="text-[#9E97C8]">UPS / DC Bus Input</span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#1B1547] border border-[#352B75] text-cyan-200 whitespace-nowrap">
                            {batteryTelemetry.upsRail.nominalLabel} Bus
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between font-mono tabular-nums">
                          <span
                            className={`text-base font-bold ${
                              batteryTelemetry.upsRail.severity === 'critical'
                                ? 'text-rose-300'
                                : batteryTelemetry.upsRail.severity === 'warning'
                                ? 'text-amber-300'
                                : 'text-cyan-200'
                            }`}
                          >
                            {batteryTelemetry.upsRail.voltageV.toFixed(2)} V
                          </span>
                          <span className="text-[10.5px] text-[#9E97C8]">
                            {batteryTelemetry.upsInputState}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#1C1647] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              batteryTelemetry.upsRail.severity === 'critical'
                                ? 'bg-rose-400'
                                : batteryTelemetry.upsRail.severity === 'warning'
                                ? 'bg-amber-400'
                                : 'bg-cyan-400'
                            }`}
                            style={{ width: `${batteryTelemetry.upsRail.fillPct}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[9.5px] font-mono text-[#7C75A6] tabular-nums">
                          <span>Min {batteryTelemetry.upsRail.minV.toFixed(1)}V</span>
                          <span>Warn &lt;{batteryTelemetry.upsRail.warnBelowV.toFixed(1)}V</span>
                          <span>Max {batteryTelemetry.upsRail.maxV.toFixed(1)}V</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {(batteryTelemetry.isLowBatteryCharge ||
                    batteryTelemetry.severity === 'warning' ||
                    batteryTelemetry.severity === 'critical') && (
                    <div
                      role="alert"
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] border ${
                        batteryTelemetry.isLowBatteryCharge || batteryTelemetry.severity === 'critical'
                          ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                          : 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {batteryTelemetry.isLowBatteryCharge
                          ? `Low battery charge health warning (${batteryTelemetry.chargePct}% < 20%) — verify AC mains and UPS battery reserve immediately.`
                          : batteryTelemetry.severity === 'critical'
                          ? 'Battery/UPS voltage below critical reserve threshold — inspect rectifier & battery bank.'
                          : 'Running on backup margin or voltage approaching low threshold — verify AC mains & charger.'}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded bg-[#110C30] border border-dashed border-[#2C2366] px-3 py-3 text-[11px] text-[#8F88BA] flex items-center gap-2">
                  <BatteryWarning className="w-4 h-4 text-[#6F689C] shrink-0" />
                  <span>
                    BBU / UPS battery charge and input voltage telemetry is not reported by this OLT or sensors are currently offline.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live PON Segment Strip: Bandwidth Utilization Mode */}
      {overlayMode === 'bandwidth' && ponStatsList.length > 0 && (
        <div className="pt-2 border-t border-[#261E59] space-y-3">
          {(sectorViewEnabled
            ? fiberSectorGroups.map((g) => ({ sectorGroup: g, items: g.stats }))
            : [{ sectorGroup: null as FiberSectorSummary | null, items: ponStatsList }]
          ).map(({ sectorGroup, items }) => {
            const isCollapsed = sectorGroup
              ? Boolean(collapsedSectors[sectorGroup.sectorName])
              : false;
            return (
              <div
                key={sectorGroup ? sectorGroup.sectorName : 'flat-bw'}
                className="space-y-2"
              >
                {sectorGroup && (
                  <button
                    type="button"
                    onClick={() => toggleSectorCollapsed(sectorGroup.sectorName)}
                    aria-expanded={!isCollapsed}
                    className="w-full flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#120D33] hover:bg-[#191345] border border-[#2B2263] text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-[#A69FD1]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                      )}
                      <span className="font-semibold text-white">
                        {sectorGroup.sectorName} Fiber Sector
                      </span>
                      <span className="font-mono text-[11px] text-[#9E97C8] tabular-nums">
                        {sectorGroup.portRangeLabel} · {sectorGroup.upCount}/{sectorGroup.ports.length} Up
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-[#B5AFDA] tabular-nums">
                      {sectorGroup.alertCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{sectorGroup.alertCount} Alert</span>
                        </span>
                      )}
                      <span>{sectorGroup.activeOnus}/{sectorGroup.totalOnus} ONUs</span>
                      <span>
                        {sectorGroup.aggregateMbps.toFixed(0)} Mbps ({sectorGroup.utilizationPct.toFixed(1)}%)
                      </span>
                    </div>
                  </button>
                )}

                {!isCollapsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                    {items.map((item) => {
                      const heat = HEAT_STYLES[item.tier];
                      const isHighlighted = inspectedPon?.port.id === item.port.id;
                      const hasAlert = item.evalInfo.hasAlert;
                      return (
                        <button
                          key={item.port.id}
                          type="button"
                          onClick={() => onSelectPort(item.port.id)}
                          onMouseEnter={() => setHoveredPonId(item.port.id)}
                          onMouseLeave={() => setHoveredPonId(null)}
                          className={`w-full text-left rounded-lg px-3 py-2.5 border transition-all cursor-pointer flex flex-col justify-between ${
                            hasAlert
                              ? 'bg-rose-500/10 border-rose-400/70'
                              : isHighlighted
                              ? 'bg-[#1E1752] border-cyan-400/60'
                              : 'bg-[#120D33] border-[#271F5A] hover:border-[#3E3388]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              {hasAlert ? (
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              ) : (
                                <span className={`w-2 h-2 rounded-full ${heat.barClass}`} />
                              )}
                              <span className="text-xs font-mono font-semibold text-white">
                                {item.port.label}
                              </span>
                              <span className="text-[10px] font-mono text-[#8D85BA]">
                                ({item.port.slotPort})
                              </span>
                            </div>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border tabular-nums ${
                                hasAlert
                                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/60'
                                  : heat.badgeClass
                              }`}
                            >
                              {item.port.status === 'Up'
                                ? `${item.utilizationPct.toFixed(1)}%`
                                : item.port.status}
                            </span>
                          </div>

                          <div className="mt-1.5 w-full h-1.5 rounded-full bg-[#0A0720] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                item.evalInfo.mbpsExceeded ? 'bg-rose-500' : heat.barClass
                              }`}
                              style={{
                                width: `${
                                  item.port.status === 'Up' ? Math.max(2, item.utilizationPct) : 0
                                }%`,
                              }}
                            />
                          </div>

                          <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-mono text-[#A69FD1] tabular-nums">
                            <span>
                              {item.aggregateMbps.toFixed(0)} / {item.evalInfo.threshold.maxMbps}M limit
                            </span>
                            <span>
                              {item.activeOnuCount}/{item.totalOnuCount} ONUs
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[#857DB5] min-w-0">
                            <span className={`truncate min-w-0 ${hasAlert ? 'text-rose-300 font-medium' : ''}`}>
                              {hasAlert ? item.evalInfo.alertSummary.join(' · ') : item.port.description}
                            </span>
                            <span className="font-mono shrink-0 whitespace-nowrap tabular-nums">
                              ↓{item.downMbps.toFixed(0)}M ↑{item.upMbps.toFixed(0)}M
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Live PON Optical Strip: ONU Rx Power Distribution & Failing Fiber Lines */}
      {overlayMode === 'rx-power' && ponStatsList.length > 0 && (
        <div className="pt-2 border-t border-[#261E59] space-y-3">
          {(sectorViewEnabled
            ? fiberSectorGroups.map((g) => ({ sectorGroup: g, items: g.stats }))
            : [{ sectorGroup: null as FiberSectorSummary | null, items: ponStatsList }]
          ).map(({ sectorGroup, items }) => {
            const isCollapsed = sectorGroup
              ? Boolean(collapsedSectors[sectorGroup.sectorName])
              : false;
            return (
              <div
                key={sectorGroup ? sectorGroup.sectorName : 'flat-rx'}
                className="space-y-2"
              >
                {sectorGroup && (
                  <button
                    type="button"
                    onClick={() => toggleSectorCollapsed(sectorGroup.sectorName)}
                    aria-expanded={!isCollapsed}
                    className="w-full flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#120D33] hover:bg-[#191345] border border-[#2B2263] text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-[#A69FD1]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                      )}
                      <span className="font-semibold text-white">
                        {sectorGroup.sectorName} Fiber Sector
                      </span>
                      <span className="font-mono text-[11px] text-[#9E97C8] tabular-nums">
                        {sectorGroup.portRangeLabel} · {sectorGroup.totalOnus} ONUs
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-[#B5AFDA] tabular-nums">
                      {sectorGroup.failingOnuCount > 0 ? (
                        <span className="text-rose-300 font-semibold">
                          {sectorGroup.failingOnuCount} Failing
                        </span>
                      ) : (
                        <span className="text-emerald-300">Optical OK</span>
                      )}
                      <span>
                        {sectorGroup.worstRxDbm !== null
                          ? `Min ${sectorGroup.worstRxDbm.toFixed(1)} dBm`
                          : 'No Rx'}
                      </span>
                    </div>
                  </button>
                )}

                {!isCollapsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                    {items.map((item) => {
                      const rxHeat = RX_HEAT_STYLES[item.rxTier];
                      const isHighlighted = inspectedPon?.port.id === item.port.id;
                      const total = Math.max(1, item.totalOnuCount);
                      const optPct = (item.optimalCount / total) * 100;
                      const marPct = (item.marginalCount / total) * 100;
                      const weakPct = (item.weakCount / total) * 100;
                      const critPct = (item.criticalCount / total) * 100;
                      const worstRx = item.evalInfo.worstOnuRxDbm;
                      const avgRx = item.evalInfo.avgOnuRxDbm;

                      return (
                        <div
                          key={item.port.id}
                          onMouseEnter={() => setHoveredPonId(item.port.id)}
                          onMouseLeave={() => setHoveredPonId(null)}
                          className={`w-full rounded-lg px-3 py-2.5 border transition-all flex flex-col justify-between gap-1.5 ${
                            item.rxTier === 'failing'
                              ? 'bg-rose-500/10 border-rose-400/65'
                              : item.rxTier === 'marginal'
                              ? 'bg-amber-500/10 border-amber-400/50'
                              : isHighlighted
                              ? 'bg-[#1E1752] border-cyan-400/60'
                              : 'bg-[#120D33] border-[#271F5A]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectPort(item.port.id)}
                            className="w-full text-left cursor-pointer space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className={`w-2 h-2 rounded-full ${rxHeat.barClass}`} />
                                <span className="text-xs font-mono font-semibold text-white">
                                  {item.port.label}
                                </span>
                                <span className="text-[10px] font-mono text-[#8D85BA]">
                                  ({item.port.slotPort})
                                </span>
                              </div>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border tabular-nums ${rxHeat.badgeClass}`}
                              >
                                {item.totalOnuCount === 0
                                  ? '0 ONU'
                                  : worstRx !== null
                                  ? `Min ${worstRx.toFixed(1)} dBm`
                                  : item.criticalCount > 0
                                  ? `${item.criticalCount} LOS`
                                  : 'N/A'}
                              </span>
                            </div>

                            {/* Proportional Stacked Rx Health Bar */}
                            <div className="w-full h-2 rounded-full bg-[#0A0720] overflow-hidden flex">
                              {item.totalOnuCount > 0 && (
                                <>
                                  {critPct > 0 && (
                                    <div
                                      className="h-full bg-rose-500"
                                      style={{ width: `${critPct}%` }}
                                      title={`Critical / LOS: ${item.criticalCount}`}
                                    />
                                  )}
                                  {weakPct > 0 && (
                                    <div
                                      className="h-full bg-orange-400"
                                      style={{ width: `${weakPct}%` }}
                                      title={`Weak (< ${item.evalInfo.threshold.minRxDbm} dBm): ${item.weakCount}`}
                                    />
                                  )}
                                  {marPct > 0 && (
                                    <div
                                      className="h-full bg-amber-300"
                                      style={{ width: `${marPct}%` }}
                                      title={`Marginal: ${item.marginalCount}`}
                                    />
                                  )}
                                  {optPct > 0 && (
                                    <div
                                      className="h-full bg-emerald-400"
                                      style={{ width: `${optPct}%` }}
                                      title={`Optimal: ${item.optimalCount}`}
                                    />
                                  )}
                                </>
                              )}
                            </div>

                            <div className="flex items-center justify-between text-[10.5px] font-mono text-[#A69FD1] tabular-nums">
                              <span>
                                Avg: {avgRx !== null ? `${avgRx.toFixed(1)} dBm` : '—'}
                              </span>
                              <span>
                                <span className="text-emerald-300">{item.optimalCount} OK</span>
                                {' · '}
                                <span className={item.failingCount > 0 ? 'text-rose-300 font-semibold' : ''}>
                                  {item.failingCount} Fail
                                </span>
                              </span>
                            </div>
                          </button>

                          {/* Quick-Spot Weakest / Failing ONUs on this Slot */}
                          {item.failingOnus.length > 0 ? (
                            <div className="pt-1 border-t border-white/10 space-y-1">
                              {item.failingOnus.slice(0, 2).map(({ onu, bucket }) => (
                                <button
                                  key={onu.id}
                                  type="button"
                                  onClick={() =>
                                    onInspectOnu ? onInspectOnu(onu) : onSelectPort(item.port.id)
                                  }
                                  title="Inspect failing fiber line telemetry"
                                  className="w-full flex items-center justify-between gap-2 text-left text-[10.5px] px-1.5 py-0.5 rounded bg-[#0E0A2A] hover:bg-[#1C154D] transition-colors cursor-pointer"
                                >
                                  <span className="truncate text-slate-200">{onu.name}</span>
                                  <span
                                    className={`font-mono font-semibold tabular-nums shrink-0 ${
                                      bucket === 'critical'
                                        ? 'text-rose-300'
                                        : bucket === 'weak'
                                        ? 'text-orange-300'
                                        : 'text-amber-200'
                                    }`}
                                  >
                                    {onu.rxPowerDbm !== null
                                      ? `${onu.rxPowerDbm.toFixed(1)} dBm`
                                      : onu.status}
                                  </span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="pt-1 border-t border-white/10 text-[10px] text-[#857DB5]">
                              {item.totalOnuCount === 0
                                ? 'No ONUs registered on slot'
                                : `All ${item.totalOnuCount} ONUs >= ${item.evalInfo.threshold.minRxDbm} dBm`}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Fiber Uplink SFP Telemetry Strip (GE5–GE8 & XGE Optical Cable TX/RX & Length Meter) */}
      {fiberUplinkSummaries.length > 0 && (
        <div className="pt-2 border-t border-[#261E59] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Network className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="font-semibold text-white">
                Optical Uplink SFP Telemetry (GE5–GE8 &amp; XGE)
              </span>
              <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                {fiberUplinkSummaries.filter((u) => u.isUp).length}/{fiberUplinkSummaries.length} Up
              </span>
            </div>
            {onOpenPortInsights && (
              <button
                type="button"
                onClick={() => onOpenPortInsights()}
                className="text-[11px] font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                Open Uplink Insights →
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {fiberUplinkSummaries
              .filter((u) => u.isUp || u.txPowerDbm !== null || u.rxPowerDbm !== null || u.lengthMeters > 0 || selectedPortId === u.port.id)
              .map((u) => {
                const isSelected = selectedPortId === u.port.id;
                const lengthBadge =
                  u.lengthMeters > 0
                    ? `${u.lengthMeters.toLocaleString()} m${
                        u.lengthSource === 'optical-estimated' ? ' (Est)' : ''
                      }`
                    : 'Not Set';
                return (
                  <button
                    key={u.port.id}
                    type="button"
                    onClick={() => onSelectPort(u.port.id)}
                    className={`w-full text-left rounded-lg px-3 py-2.5 border transition-all cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#1E1752] border-amber-400/70'
                        : u.isUp
                        ? 'bg-[#120D33] border-emerald-500/40 hover:border-cyan-400/60'
                        : 'bg-[#120D33] border-[#271F5A] hover:border-[#3E3388]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            u.isUp ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        <span className="text-xs font-mono font-semibold text-white">
                          {u.port.label}
                        </span>
                        <span className="text-[10px] font-mono text-[#8D85BA]">
                          ({u.port.slotPort})
                        </span>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border tabular-nums ${
                          u.isUp
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                            : 'bg-slate-700/30 text-slate-400 border-slate-600/40'
                        }`}
                      >
                        {u.port.status} · {u.port.speed}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 border-t border-white/10 text-[10.5px] font-mono tabular-nums">
                      <span className="text-slate-200">
                        Tx:{' '}
                        <span className="text-white font-semibold">
                          {u.txPowerDbm !== null
                            ? `${u.txPowerDbm > 0 ? '+' : ''}${u.txPowerDbm.toFixed(2)} dBm`
                            : '--'}
                        </span>
                      </span>
                      <span className="text-emerald-300 text-right">
                        Rx:{' '}
                        <span className="font-semibold">
                          {u.rxPowerDbm !== null ? `${u.rxPowerDbm.toFixed(2)} dBm` : '--'}
                        </span>
                      </span>
                      <span className="text-cyan-200">
                        Len: <span className="font-semibold">{lengthBadge}</span>
                      </span>
                      <span className="text-[#B5AFDA] text-right">
                        ↓{u.downloadMbps.toFixed(0)}M ↑{u.uploadMbps.toFixed(0)}M
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#857DB5] min-w-0">
                      <span className="truncate min-w-0">{u.peerName}</span>
                      <span className="font-mono shrink-0 tabular-nums">
                        {u.temperatureC !== null ? `${u.temperatureC.toFixed(1)}°C` : '--'}
                        {u.biasMa !== null ? ` · ${u.biasMa.toFixed(1)}mA` : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </section>
  );
});


