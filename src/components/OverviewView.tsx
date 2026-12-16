import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Columns2,
  Fan,
  FileSpreadsheet,
  Gauge,
  LayoutGrid,
  Network,
  Radio,
  RefreshCw,
  Search,
  Server,
  Trash2,
  UserCheck,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  AlarmEntry,
  AlarmTrendPoint,
  BillingPortalSummary,
  CustomerProfile,
  FiberHealthAlert,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  OnuStatus,
  PonThresholdConfig,
  SpeedTestResult,
  TrafficPoint,
} from '../types/olt';
import {
  DEFAULT_PON_THRESHOLDS,
  evaluatePonPort,
  getEffectivePonThreshold,
} from '../utils/ponThresholds';
import { computePortRoadAndReceiveMetrics } from '../utils/ponSfpRoadTelemetry';
import {
  analyzeUplinkPort,
  isUplinkPort,
  loadUplinkConfigs,
  UplinkCustomConfig,
  UplinkProbeState,
} from '../utils/uplinkTelemetry';
import { BillingPortalSummaryCards } from './BillingPortalSummaryCards';
import { CustomerOltSearchPanel } from './CustomerOltSearchPanel';
import { WhatsAppFaultShareButton } from './WhatsAppFaultShareButton';
import { getPonTechBadgeClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';

interface OverviewViewProps {
  systemInfo: OltSystemInfo;
  ports?: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  billingSummary?: BillingPortalSummary | null;
  primaryCustomerUrl?: string;
  thresholds?: PonThresholdConfig;
  alarms: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  trafficSeries: TrafficPoint[];
  alarmTrend: AlarmTrendPoint[];
  lang: 'en' | 'bn';
  onNavigateToOnus: (filter?: OnuStatus | 'All' | 'Alarm') => void;
  onSelectPort?: (portId: string) => void;
  onOpenThresholdSettings?: () => void;
  onAcknowledgeAlarm: (alarmId: string) => void;
  onClearAlarm: (alarmId: string) => void;
  onAcknowledgeFiberAlert?: (alertId: string) => void;
  onSaveSpeedTestResult?: (result: SpeedTestResult) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onUpdateCustomerSpeedLink?: (
    customerCode: string,
    patch: { speedTestUrl?: string; autoSpeedTestEnabled?: boolean }
  ) => void;
  onAuditOnu?: (onuId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenHomeSystems?: () => void;
  onOpenCustomers?: () => void;
  onOpenSyncModal?: () => void;
  onTriggerSyncNow?: () => void;
  onOpenDualPortals?: () => void;
  onRequestClearAllData?: () => void;
  onAutoImportCustomersFromOnus?: () => void;
  onOpenBandwidthTab?: () => void;
  onOpenSfpTelemetryTab?: () => void;
  onOpenPortInsights?: (portId?: string) => void;
  oltPortalUrl?: string;
  autoSyncStatus?: {
    enabled: boolean;
    intervalSec: number;
    lastSyncedAt?: string;
    syncing?: boolean;
  };
  isDemoDataset?: boolean;
  readOnly?: boolean;
  canViewFinancials?: boolean;
}

const CircularGauge: React.FC<{
  percent: number;
  label: string;
  sublabel?: string;
  color: string;
}> = ({ percent, label, sublabel, color }) => {
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <div className="relative w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center">
        <svg className="w-16 h-16 sm:w-20 sm:h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
          <circle
            cx="40"
            cy="40"
            r={radius}
            fill="none"
            stroke="#1E293B"
            strokeWidth="7"
          />
          <circle
            cx="40"
            cy="40"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-all duration-500"
          />
        </svg>
        <span className="absolute text-xs sm:text-[15px] font-semibold font-mono text-white tabular-nums">
          {Math.round(clamped)}%
        </span>
      </div>
      <span className="text-[11px] sm:text-xs text-slate-300 text-center">{label}</span>
      {sublabel && (
        <span className="text-[9.5px] sm:text-[10px] font-mono text-slate-400 tabular-nums text-center truncate max-w-full">
          {sublabel}
        </span>
      )}
    </div>
  );
};

const ThermometerGauge: React.FC<{ tempC: number; label: string }> = ({ tempC, label }) => {
  const fillRatio = Math.max(0.15, Math.min(1, tempC / 80));
  const liquidHeight = Math.round(fillRatio * 40);

  return (
    <div className="flex items-center gap-3">
      <svg width="36" height="72" viewBox="0 0 36 72" fill="none" aria-hidden="true">
        {/* Outer glass tube */}
        <rect x="8" y="4" width="10" height="44" rx="5" fill="#0A101F" stroke="#334155" strokeWidth="1.5" />
        <circle cx="13" cy="56" r="9" fill="#0A101F" stroke="#334155" strokeWidth="1.5" />
        {/* Emerald / Teal liquid */}
        <circle cx="13" cy="56" r="6" fill="url(#thermo_grad)" />
        <rect
          x="10.5"
          y={48 - liquidHeight}
          width="5"
          height={liquidHeight + 6}
          rx="2.5"
          fill="url(#thermo_grad)"
        />
        {/* Scale tick marks */}
        {[10, 16, 22, 28, 34, 40, 46].map((y, idx) => (
          <line
            key={y}
            x1="21"
            y1={y}
            x2={idx % 2 === 0 ? '29' : '26'}
            y2={y}
            stroke="#64748B"
            strokeWidth="1.2"
          />
        ))}
        <defs>
          <linearGradient id="thermo_grad" x1="13" y1="10" x2="13" y2="62" gradientUnits="userSpaceOnUse">
            <stop stopColor="#38BDF8" />
            <stop offset="1" stopColor="#10B981" />
          </linearGradient>
        </defs>
      </svg>
      <div className="flex flex-col">
        <span className="text-[22px] font-semibold font-mono text-white tabular-nums leading-tight">
          {tempC.toFixed(1)}°C
        </span>
        <span className="text-xs text-slate-300 mt-1">{label}</span>
      </div>
    </div>
  );
};

export const OverviewView: React.FC<OverviewViewProps> = React.memo(({
  systemInfo,
  ports = [],
  onus,
  customers = [],
  billingSummary = null,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  thresholds = DEFAULT_PON_THRESHOLDS,
  alarms,
  fiberHealthAlerts = [],
  trafficSeries,
  alarmTrend,
  lang,
  onNavigateToOnus,
  onSelectPort,
  onOpenThresholdSettings,
  onAcknowledgeAlarm,
  onClearAlarm,
  onAcknowledgeFiberAlert,
  onSaveSpeedTestResult,
  onUpdateCustomer,
  onUpdateCustomerSpeedLink,
  onAuditOnu,
  onInspectLine,
  onOpenHomeSystems,
  onOpenCustomers,
  onOpenSyncModal,
  onTriggerSyncNow,
  onOpenDualPortals,
  onRequestClearAllData,
  onAutoImportCustomersFromOnus,
  onOpenBandwidthTab,
  onOpenSfpTelemetryTab,
  onOpenPortInsights,
  oltPortalUrl,
  autoSyncStatus,
  isDemoDataset = false,
  readOnly = false,
  canViewFinancials = true,
}) => {
  const [hoveredRateIdx, setHoveredRateIdx] = useState<number | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [selectedAlarm, setSelectedAlarm] = useState<AlarmEntry | null>(null);
  const [showAllAlarmsModal, setShowAllAlarmsModal] = useState(false);
  const [uplinkProbe, setUplinkProbe] = useState<UplinkProbeState | null>(null);
  const [uplinkPinging, setUplinkPinging] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<
    'all' | 'summary' | 'ports' | 'directory' | 'alarms'
  >('all');

  const runOverviewUplinkPing = useCallback(async () => {
    setUplinkPinging(true);
    try {
      const targetUrl = (oltPortalUrl || '').trim() || 'http://103.158.206.4:6560';
      const resp = await fetch(`/api/olt/probe?url=${encodeURIComponent(targetUrl)}`);
      const data = await resp.json();
      setUplinkProbe({
        reachable: Boolean(data.reachable),
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
        checkedAt: new Date().toLocaleTimeString(),
        error: data.error,
      });
    } catch {
      setUplinkProbe({
        reachable: false,
        latencyMs: 0,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } finally {
      setUplinkPinging(false);
    }
  }, [oltPortalUrl]);

  useEffect(() => {
    runOverviewUplinkPing();
  }, [runOverviewUplinkPing]);

  const [customUplinkConfigs, setCustomUplinkConfigs] = useState<Record<string, UplinkCustomConfig>>(() =>
    loadUplinkConfigs()
  );

  useEffect(() => {
    const syncConfigs = () => setCustomUplinkConfigs(loadUplinkConfigs());
    window.addEventListener('olt-uplink-config-updated', syncConfigs);
    window.addEventListener('storage', syncConfigs);
    return () => {
      window.removeEventListener('olt-uplink-config-updated', syncConfigs);
      window.removeEventListener('storage', syncConfigs);
    };
  }, []);

  const uplinkSummaries = useMemo(() => {
    return ports
      .filter((p) => isUplinkPort(p))
      .map((p) => analyzeUplinkPort(p, uplinkProbe, customUplinkConfigs[p.id]));
  }, [ports, uplinkProbe, customUplinkConfigs]);

  const uplinkSummaryById = useMemo(() => {
    const map = new Map<string, (typeof uplinkSummaries)[number]>();
    for (const u of uplinkSummaries) map.set(u.port.id, u);
    return map;
  }, [uplinkSummaries]);
  const [quickMacQuery, setQuickMacQuery] = useState('');
  const [lineSearch, setLineSearch] = useState('');
  const [linePonFilter, setLinePonFilter] = useState<string>('All');
  const [lineTechFilter, setLineTechFilter] = useState<'All' | 'XPON' | 'EPON' | 'GPON'>('All');
  const [lineStatusFilter, setLineStatusFilter] = useState<
    | 'All'
    | 'ActiveOnu'
    | 'OnlineOnu'
    | 'OfflineOnu'
    | 'ActiveCustomer'
    | 'BillingActiveCustomer'
    | 'OfflineCustomer'
  >('All');
  const [lineFaultOnly, setLineFaultOnly] = useState<boolean>(false);
  const [linePage, setLinePage] = useState<number>(1);
  const LINE_PAGE_SIZE = 15;

  const onuById = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) map.set(o.id, o);
    return map;
  }, [onus]);

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    }
    return map;
  }, [customers]);

  const isMemberOnline = (c: CustomerProfile, linked?: OnuDevice): boolean => {
    if (c.connectionStatus === 'Online') return true;
    if (c.connectionStatus === 'Offline') return false;
    if (c.billingStatus === 'Suspended') return false;
    if (linked) return linked.status === 'Online' && linked.active;
    return c.billingStatus === 'Active';
  };

  const filteredOverviewOnus = useMemo(() => {
    const q = lineSearch.trim().toLowerCase();
    return onus.filter((o) => {
      if (linePonFilter !== 'All' && o.ponPortId !== linePonFilter) return false;
      const tech = resolveOnuPonTechnology(o, systemInfo.model);
      if (lineTechFilter !== 'All' && tech !== lineTechFilter) return false;
      const linkedCust = customerByOnuId.get(o.id);
      if (lineStatusFilter === 'ActiveOnu' && !o.active) return false;
      if (lineStatusFilter === 'OnlineOnu' && o.status !== 'Online') return false;
      if (lineStatusFilter === 'OfflineOnu' && o.status === 'Online') return false;
      if (
        lineStatusFilter === 'ActiveCustomer' &&
        (!linkedCust || !isMemberOnline(linkedCust, o))
      ) {
        return false;
      }
      if (
        lineStatusFilter === 'BillingActiveCustomer' &&
        (!linkedCust || linkedCust.billingStatus !== 'Active')
      ) {
        return false;
      }
      if (
        lineStatusFilter === 'OfflineCustomer' &&
        (!linkedCust || isMemberOnline(linkedCust, o))
      ) {
        return false;
      }
      if (
        lineFaultOnly &&
        !o.hasAlarm &&
        o.status === 'Online' &&
        o.trafficActive &&
        (o.rxPowerDbm === null || o.rxPowerDbm >= -25)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        tech.toLowerCase().includes(q) ||
        (o.offlineReason?.toLowerCase().includes(q) ?? false) ||
        (linkedCust?.fullName.toLowerCase().includes(q) ?? false) ||
        (linkedCust?.customerCode.toLowerCase().includes(q) ?? false) ||
        (linkedCust?.phone.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    onus,
    customerByOnuId,
    lineSearch,
    linePonFilter,
    lineTechFilter,
    lineStatusFilter,
    lineFaultOnly,
  ]);

  const totalLinePages = Math.max(1, Math.ceil(filteredOverviewOnus.length / LINE_PAGE_SIZE));
  const safeLinePage = Math.min(linePage, totalLinePages);
  const pagedOverviewOnus = useMemo(() => {
    const start = (safeLinePage - 1) * LINE_PAGE_SIZE;
    return filteredOverviewOnus.slice(start, start + LINE_PAGE_SIZE);
  }, [filteredOverviewOnus, safeLinePage]);

  // Dynamic ONU calculations
  const registeredCount = onus.length;
  const onlineCount = onus.filter((o) => o.status === 'Online').length;
  const activeCount = onus.filter((o) => o.active).length;
  const offlineCount = Math.max(0, registeredCount - onlineCount);
  const alarmCount = onus.filter((o) => o.hasAlarm || o.status === 'LOS' || o.status === 'Dying Gasp').length;

  const onlinePct = registeredCount > 0 ? (onlineCount / registeredCount) * 100 : 0;
  const activePct = registeredCount > 0 ? (activeCount / registeredCount) * 100 : 0;
  const alarmPct = registeredCount > 0 ? (alarmCount / registeredCount) * 100 : 0;

  // Dynamic Customer / Member calculations (distinguish Online PPPoE vs Billing Active vs Expired/Due vs Disabled)
  const totalCustomers = billingSummary?.totalPortalCustomers ?? customers.length;
  const activeBillingCustomersCount =
    billingSummary?.userStatusActive ??
    customers.filter((c) => c.billingStatus === 'Active').length;
  const dueLinesCount = customers.filter((c) => c.billingStatus === 'Due').length;
  const suspendedLinesCount = customers.filter((c) => c.billingStatus === 'Suspended').length;
  const linkedCustomersCount = customers.filter(
    (c) => Boolean(c.linkedOnuId && onuById.has(c.linkedOnuId))
  ).length;
  const activeOnlineLinesCount = customers.filter((c) => {
    if (!c.linkedOnuId) return false;
    const linked = onuById.get(c.linkedOnuId);
    return isMemberOnline(c, linked);
  }).length;
  const activeLinesCount =
    billingSummary?.userStatusOnline ??
    customers.filter((c) => {
      const linked = c.linkedOnuId ? onuById.get(c.linkedOnuId) : undefined;
      return isMemberOnline(c, linked);
    }).length;
  const closedLinesCount =
    billingSummary?.userStatusOffline ?? Math.max(0, totalCustomers - activeLinesCount);
  const activeLinesPct =
    totalCustomers > 0 ? (activeLinesCount / totalCustomers) * 100 : 0;

  const ponBreakdown = useMemo(
    () =>
      ['PON1', 'PON2', 'PON3', 'PON4'].map((ponId) => {
        const list = onus.filter((o) => o.ponPortId === ponId);
        const online = list.filter((o) => o.status === 'Online').length;
        const active = list.filter((o) => o.active).length;
        const offline = Math.max(0, list.length - online);
        const alarm = list.filter(
          (o) => o.hasAlarm || o.status === 'LOS' || o.status === 'Dying Gasp'
        ).length;
        let xponCount = 0;
        let eponCount = 0;
        let gponCount = 0;
        for (const o of list) {
          const tech = resolveOnuPonTechnology(o, systemInfo.model);
          if (tech === 'XPON') xponCount++;
          else if (tech === 'GPON') gponCount++;
          else eponCount++;
        }
        return {
          ponId,
          total: list.length,
          online,
          offline,
          active,
          alarm,
          xponCount,
          eponCount,
          gponCount,
        };
      }),
    [onus, systemInfo.model]
  );

  const techCounts = useMemo(() => {
    let xpon = 0;
    let epon = 0;
    let gpon = 0;
    for (const o of onus) {
      const tech = resolveOnuPonTechnology(o, systemInfo.model);
      if (tech === 'XPON') xpon++;
      else if (tech === 'GPON') gpon++;
      else epon++;
    }
    return { xpon, epon, gpon };
  }, [onus, systemInfo.model]);

  // 4x2 Grid (8 Tiles) of PON & Optical Uplink Port Status Tiles (Green -> Yellow -> Red)
  const portDensityTiles = useMemo(() => {
    const ponOnly = ports.filter((p) => p.group === 'PON');
    const fiberUplinks = ports.filter((p) => p.group === 'GE_SFP' || p.group === 'XGE');
    const copperUplinks = ports.filter((p) => p.group === 'GE_COPPER');
    const ponAndUplink = [
      ...ponOnly,
      ...(fiberUplinks.length > 0 ? fiberUplinks : copperUplinks),
    ];
    const orderedIds = ['PON1', 'PON2', 'PON3', 'PON4', 'GE_SFP_1', 'GE_SFP_2', 'GE_SFP_3', 'GE_SFP_4'];
    const tiles = orderedIds.map((id, idx) => {
      const port =
        ports.find((p) => p.id === id) ||
        ponAndUplink[idx] || {
          id,
          label: id,
          slotPort: `0/0/${idx + 1}`,
          group: id.startsWith('PON') ? ('PON' as const) : ('GE_SFP' as const),
          media: 'Fiber' as const,
          status: 'Down' as const,
          adminEnabled: true,
          speed: id.startsWith('PON') ? '1.25G' : '1000M',
          duplex: 'Full' as const,
          pvid: 1,
          description: id,
          txPowerDbm: null,
          rxPowerDbm: null,
          temperatureC: null,
          voltageV: null,
          biasMa: null,
          rxMbps: 0,
          txMbps: 0,
          packetsRx: 0,
          packetsTx: 0,
          crcErrors: 0,
          dropErrors: 0,
        };

      const portOnus = onus.filter((o) => o.ponPortId === port.id);
      const isPon = port.group === 'PON';
      const evalInfo = isPon ? evaluatePonPort(port, portOnus, thresholds) : null;
      const is10G = (port.speed || '').toUpperCase().includes('10G');
      const effThreshold = isPon
        ? getEffectivePonThreshold(thresholds, port.id).maxMbps
        : Math.max(100, is10G ? 8000 : thresholds.defaultMaxMbps);

      const liveMbps = isPon
        ? evalInfo?.aggregateMbps ?? Number((port.rxMbps + port.txMbps).toFixed(1))
        : Number((port.rxMbps + port.txMbps).toFixed(1));
      const utilPct = effThreshold > 0 ? Math.min(140, Math.round((liveMbps / effThreshold) * 100)) : 0;

      const isCritical =
        port.status === 'Down' ||
        utilPct >= 100 ||
        (evalInfo?.mbpsExceeded ?? false) ||
        ((evalInfo?.rxDbmBreached ?? false) && (evalInfo?.weakOnusCount ?? 0) > 0 && utilPct >= 85);
      const isWarning =
        !isCritical &&
        (utilPct >= 70 || (evalInfo?.hasAlert ?? false) || (evalInfo?.hasSfpIssue ?? false));

      const zone: 'green' | 'yellow' | 'red' = isCritical
        ? 'red'
        : isWarning
        ? 'yellow'
        : 'green';

      const uplinkSummary = !isPon ? uplinkSummaryById.get(port.id) || null : null;
      const roadMetrics = computePortRoadAndReceiveMetrics(
        port,
        portOnus,
        uplinkSummary,
        uplinkProbe?.reachable ? uplinkProbe.latencyMs : null
      );

      return {
        port,
        isPon,
        liveMbps,
        effThreshold,
        utilPct,
        onuCount: portOnus.length,
        onlineOnus: portOnus.filter((o) => o.status === 'Online').length,
        worstRxDbm: evalInfo?.worstOnuRxDbm ?? null,
        roadMetrics,
        uplinkSummary,
        zone,
      };
    });
    return tiles;
  }, [ports, onus, thresholds, uplinkProbe, uplinkSummaryById]);

  const ponRoadPowerTiles = useMemo(
    () => portDensityTiles.filter((t) => t.port.id.startsWith('PON')),
    [portDensityTiles]
  );

  const ponPowerById = useMemo(() => {
    const map = new Map<string, (typeof portDensityTiles)[number]>();
    for (const tile of ponRoadPowerTiles) {
      map.set(tile.port.id, tile);
    }
    return map;
  }, [ponRoadPowerTiles]);

  // Concentric multi-ring SVG geometry
  const ringSpecs = [
    { r: 54, pct: onlinePct, color: '#22C55E' },
    { r: 44, pct: activePct, color: '#6366F1' },
    { r: 34, pct: alarmPct, color: '#9333EA' },
  ];

  // Rate Chart Geometry
  const rateMaxY = useMemo(() => {
    const peak = Math.max(
      10,
      ...trafficSeries.map((pt) => Math.max(pt.txMbps, pt.rxMbps))
    );
    return Math.ceil(peak / 50) * 50;
  }, [trafficSeries]);

  const chartW = 420;
  const chartH = 156;
  const padL = 32;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const getRateCoords = (val: number, idx: number) => {
    const x =
      trafficSeries.length > 1
        ? padL + (idx / (trafficSeries.length - 1)) * innerW
        : padL;
    const y = padT + innerH - (val / rateMaxY) * innerH;
    return { x, y };
  };

  const rxPoints = trafficSeries.map((pt, i) => getRateCoords(pt.rxMbps, i));
  const txPoints = trafficSeries.map((pt, i) => getRateCoords(pt.txMbps, i));

  const rxLinePath = rxPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const rxAreaPath =
    rxPoints.length > 0
      ? `${rxLinePath} L ${rxPoints[rxPoints.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(
          1
        )} L ${rxPoints[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';
  const txLinePath = txPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  // Alarm Trend Chart Geometry
  const trendW = 420;
  const trendH = 156;
  const trendMaxY = 10;
  const tInnerW = trendW - padL - padR;
  const tInnerH = trendH - padT - padB;

  const buildTrendPath = (key: 'critical' | 'major' | 'minor' | 'warning') =>
    alarmTrend
      .map((pt, i) => {
        const x =
          alarmTrend.length > 1
            ? padL + (i / (alarmTrend.length - 1)) * tInnerW
            : padL;
        const y = padT + tInnerH - (Math.min(trendMaxY, pt[key]) / trendMaxY) * tInnerH;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

  const visibleAlarms = alarms.slice(0, 5);

  return (
    <div className="space-y-4">
      {/* Data Status & Fresh Unified Web Apps Bar */}
      <div className="rounded-2xl bg-[#0D1426] border border-slate-800 px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5 text-slate-300">
          <span
            className={`font-semibold ${
              isDemoDataset
                ? 'text-amber-300'
                : onus.length === 0 && customers.length === 0
                ? 'text-sky-300'
                : 'text-emerald-300'
            }`}
          >
            {isDemoDataset
              ? `পুরনো/স্যাম্পল ডেটা: ${onus.length} ONUs · ${customers.length} Customers`
              : onus.length === 0 && customers.length === 0
              ? 'ক্লিন স্টেট (০ তথ্য) — নতুন OLT ও কাস্টমার যুক্ত করার জন্য প্রস্তুত'
              : `সিঙ্কড ডেটা: ${onus.length} ONUs · ${customers.length} Customers`}
          </span>
          {autoSyncStatus?.enabled && (
            <>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5 text-sky-300 font-mono text-[11px] tabular-nums">
                <RefreshCw
                  className={`w-3 h-3 ${autoSyncStatus.syncing ? 'animate-spin' : ''}`}
                />
                <span>
                  Auto-Sync {autoSyncStatus.intervalSec}s
                  {autoSyncStatus.lastSyncedAt ? ` · ${autoSyncStatus.lastSyncedAt}` : ''}
                </span>
              </span>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          {onOpenBandwidthTab && (
            <button
              type="button"
              onClick={onOpenBandwidthTab}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-100 font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              <Activity className="w-3.5 h-3.5 text-indigo-300" />
              <span>PON Bandwidth, Ping & SFP</span>
            </button>
          )}
          {onOpenDualPortals && (
            <button
              type="button"
              onClick={onOpenDualPortals}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>OLT & Customers Web</span>
            </button>
          )}
          {onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync OLT + Billing</span>
            </button>
          )}
          {onRequestClearAllData && (onus.length > 0 || customers.length > 0) && (
            <button
              type="button"
              onClick={onRequestClearAllData}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600/85 hover:bg-rose-500 text-white font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>আগের সব তথ্য মুছুন</span>
            </button>
          )}
        </div>
      </div>

      {/* Executive 4-Card Responsive Summary Widgets */}
      {(() => {
        const latestTraffic = trafficSeries[trafficSeries.length - 1];
        const liveRx =
          latestTraffic?.rxMbps ??
          ports.filter((p) => p.group === 'PON').reduce((s, p) => s + p.rxMbps, 0);
        const liveTx =
          latestTraffic?.txMbps ??
          ports.filter((p) => p.group === 'PON').reduce((s, p) => s + p.txMbps, 0);
        const totalMbps = liveRx + liveTx;
        const ponUp = ports.filter((p) => p.group === 'PON' && p.status === 'Up').length;
        const ponTotal = ports.filter((p) => p.group === 'PON').length;
        const unackAlarms =
          alarms.filter((a) => !a.acknowledged).length +
          fiberHealthAlerts.filter((a) => !a.acknowledged).length;

        return (
          <section
            aria-label="Dashboard summary KPI widgets"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3"
          >
            <button
              type="button"
              onClick={() => (onOpenCustomers ? onOpenCustomers() : setSectionFilter('summary'))}
              className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-emerald-500/45 p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>{lang === 'bn' ? 'সদস্য ও লাইন' : 'Active Subscribers'}</span>
                <Users className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-2xl font-bold font-mono text-white">
                  {activeLinesCount}
                  <span className="text-xs font-normal text-slate-400">/{totalCustomers}</span>
                </span>
                <span className="text-xs font-mono font-semibold text-emerald-400">
                  {activeLinesPct.toFixed(0)}% Online
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                Billing Active {activeBillingCustomersCount} · Due {dueLinesCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-sky-500/45 p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>{lang === 'bn' ? 'অনু ও PON পোর্ট' : 'OLT & ONU Fleet'}</span>
                <Wifi className="w-4 h-4 text-sky-400 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-2xl font-bold font-mono text-white">
                  {onlineCount}
                  <span className="text-xs font-normal text-slate-400">/{registeredCount}</span>
                </span>
                <span className="text-xs font-mono font-semibold text-sky-300">
                  PON {ponUp}/{ponTotal} Up
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                {onlinePct.toFixed(1)}% Online · Offline {offlineCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onOpenBandwidthTab ? onOpenBandwidthTab() : setSectionFilter('ports')
              }
              className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-cyan-500/45 p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>{lang === 'bn' ? 'মোট ব্যান্ডউইথ' : 'Live Throughput'}</span>
                <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-2xl font-bold font-mono text-white">
                  {totalMbps.toFixed(0)}
                  <span className="text-xs font-normal text-slate-400"> Mbps</span>
                </span>
                <span className="text-xs font-mono text-cyan-300">
                  {uplinkProbe?.reachable ? `${uplinkProbe.latencyMs}ms Ping` : 'Uplink'}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                ↓Rx {liveRx.toFixed(1)}M · ↑Tx {liveTx.toFixed(1)}M
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSectionFilter('alarms')}
              className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-amber-500/45 p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>{lang === 'bn' ? 'অ্যালার্ম ও চ্যাসিস' : 'Health & Alarms'}</span>
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    unackAlarms > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2 tabular-nums">
                <span
                  className={`text-2xl font-bold font-mono ${
                    unackAlarms > 0 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {unackAlarms}
                  <span className="text-xs font-normal text-slate-400">
                    {' '}
                    {lang === 'bn' ? 'অ্যালার্ম' : 'Active'}
                  </span>
                </span>
                <span className="text-xs font-mono text-slate-300">
                  {systemInfo.temperatureC.toFixed(1)}°C
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                CPU {Math.round(systemInfo.cpuPercent)}% · Mem {Math.round(systemInfo.memoryPercent)}%
              </div>
            </button>
          </section>
        );
      })()}

      {/* Responsive Dashboard Section Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0D1426] border border-slate-800 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 text-slate-300 font-medium shrink-0">
          <LayoutGrid className="w-3.5 h-3.5 text-sky-400" />
          <span>{lang === 'bn' ? 'ড্যাশবোর্ড সেকশন:' : 'Dashboard View:'}</span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
          {(
            [
              { id: 'all', en: 'All Widgets', bn: 'সব উইজেট' },
              { id: 'summary', en: 'Subscribers & OLT', bn: 'সদস্য ও OLT' },
              { id: 'ports', en: 'PON & Uplinks', bn: 'PON ও আপলিংক' },
              { id: 'directory', en: 'ONU Directory', bn: 'ONU তালিকা' },
              { id: 'alarms', en: 'Telemetry & Alarms', bn: 'টেলিমেট্রি ও অ্যালার্ম' },
            ] as const
          ).map((tab) => {
            const active = sectionFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionFilter(tab.id)}
                className={`min-h-[34px] px-3 py-1 rounded-lg font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-bold'
                    : 'bg-[#0F172A] hover:bg-slate-800 border border-slate-800 text-slate-300'
                }`}
              >
                {lang === 'bn' ? tab.bn : tab.en}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Customer + OLT Quick Search (Instant Customer + OLT Info Card) */}
      <CustomerOltSearchPanel
        systemInfo={systemInfo}
        ports={ports}
        customers={customers}
        onus={onus}
        primaryCustomerUrl={primaryCustomerUrl}
        onInspectLine={onInspectLine}
        onOpenFiberAudit={onAuditOnu}
        onOpenCustomersTab={onOpenCustomers}
        onUpdateCustomer={onUpdateCustomer}
        onSaveSpeedTestResult={onSaveSpeedTestResult}
        onUpdateCustomerSpeedLink={onUpdateCustomerSpeedLink}
        compactByDefault
        readOnly={readOnly}
      />

      {/* সদস্য INFORMATION ও OLT INFORMATION (Active Lines & Active ONUs Summary) */}
      {(sectionFilter === 'all' || sectionFilter === 'summary') && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: সদস্য INFORMATION (Customer & Active Lines) */}
        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                <Users className="w-4.5 h-4.5 text-emerald-300" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  সদস্য INFORMATION (Active Lines)
                </h2>
                <p className="text-[11px] text-slate-400">
                  কতগুলো গ্রাহক লাইন এক্টিভ, বকেয়া ও ONU-তে লিংকড আছে
                </p>
              </div>
            </div>
            {onOpenCustomers && (
              <button
                type="button"
                onClick={onOpenCustomers}
                className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 whitespace-nowrap cursor-pointer"
              >
                সদস্য তালিকা →
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Row 1: সদস্য (Members) */}
            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('ActiveCustomer');
                setLinePage(1);
              }}
              className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3 text-left hover:bg-emerald-500/15 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-emerald-200">
                <span>Online সদস্য</span>
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                {activeLinesCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-300 mt-0.5">
                {activeLinesPct.toFixed(0)}% · ONU Up {activeOnlineLinesCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('BillingActiveCustomer');
                setLinePage(1);
              }}
              className="rounded-lg bg-cyan-500/10 border border-cyan-500/35 p-3 text-left hover:bg-cyan-500/15 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-cyan-200">
                <span>Active সদস্য</span>
                <Activity className="w-3.5 h-3.5 text-cyan-300" />
              </div>
              <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                {activeBillingCustomersCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-300 mt-0.5">
                বকেয়া (Due) {dueLinesCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('OfflineCustomer');
                setLinePage(1);
              }}
              className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-3 text-left hover:bg-rose-500/15 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-rose-200">Offline সদস্য</div>
              <div className="text-xl font-bold font-mono text-rose-400 tabular-nums mt-1">
                {closedLinesCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-300 mt-0.5">
                Disabled {suspendedLinesCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenCustomers?.()}
              className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 text-left hover:border-indigo-400/50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-400">মোট সদস্য</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                {totalCustomers}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                ONU লিংকড: {linkedCustomersCount}
              </div>
            </button>

            {/* Row 2: অনু (ONUs) */}
            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('OnlineOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-[#0A101F] border border-emerald-500/30 p-3 text-left hover:border-emerald-400/60 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-emerald-200">Online অনু</div>
              <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-1">
                {onlineCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                {onlinePct.toFixed(1)}% Online
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('ActiveOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-[#0A101F] border border-indigo-400/35 p-3 text-left hover:border-indigo-400/65 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-indigo-200">Active অনু</div>
              <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                {activeCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                {activePct.toFixed(1)}% Active
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('OfflineOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-[#0A101F] border border-rose-500/30 p-3 text-left hover:border-rose-400/60 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-rose-200">Off-line অনু</div>
              <div className="text-xl font-bold font-mono text-rose-400 tabular-nums mt-1">
                {offlineCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                Alarm {alarmCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 text-left hover:border-cyan-400/50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-400">মোট অনু (OLT)</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                {registeredCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5 tabular-nums">
                EPON {techCounts.epon} · GPON {techCounts.gpon} · XPON {techCounts.xpon}
              </div>
            </button>
          </div>

          {totalCustomers === 0 ? (
            <div className="rounded-lg bg-[#0A101F] border border-dashed border-slate-700/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                এখনো কোনো সদস্য যুক্ত করা হয়নি। Excel সিট বা Live Billing থেকে আনুন।
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenSyncModal && (
                  <button
                    type="button"
                    onClick={onOpenSyncModal}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel / Sync</span>
                  </button>
                )}
                {onAutoImportCustomersFromOnus && registeredCount > 0 && (
                  <button
                    type="button"
                    onClick={onAutoImportCustomersFromOnus}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{registeredCount}টি ONU থেকে সদস্য তৈরি করুন</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {registeredCount > 0 &&
                (linkedCustomersCount === 0 ||
                  totalCustomers < Math.floor(registeredCount * 0.25)) && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-start gap-2 text-amber-100">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        OLT-তে <strong className="font-mono">{registeredCount}</strong>টি ONU আছে,
                        কিন্তু Billing থেকে মাত্র{' '}
                        <strong className="font-mono">{totalCustomers}</strong> জন সদস্য ও{' '}
                        <strong className="font-mono">{linkedCustomersCount}</strong>টি ONU লিংক পাওয়া গেছে।
                        সম্পূর্ণ কাস্টমার তালিকা পেতে Billing-এ লগইন/সিঙ্ক করুন বা ONU থেকে সদস্য তৈরি করুন।
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onOpenSyncModal && (
                        <button
                          type="button"
                          onClick={onOpenSyncModal}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                        >
                          Sync Billing Web
                        </button>
                      )}
                      {onAutoImportCustomersFromOnus && (
                        <button
                          type="button"
                          onClick={onAutoImportCustomersFromOnus}
                          className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                        >
                          ONU থেকে সদস্য যোগ ({Math.max(0, registeredCount - linkedCustomersCount)})
                        </button>
                      )}
                    </div>
                  </div>
                )}

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>সদস্যদের লাইভ অবস্থা (Online ও Offline)</span>
                <span className="font-mono">
                  <span className="text-emerald-300">{activeLinesCount} Online</span> ·{' '}
                  <span className="text-rose-400">{closedLinesCount} Offline</span>
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {customers
                  .slice(0, 4)
                  .map((cust) => {
                    const onu = cust.linkedOnuId ? onuById.get(cust.linkedOnuId) : undefined;
                    const online = isMemberOnline(cust, onu);
                    return (
                      <button
                        key={cust.id}
                        type="button"
                        onClick={() => {
                          if (onu && onInspectLine) onInspectLine(onu);
                          else onOpenCustomers?.();
                        }}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#0A101F] border border-slate-800 hover:border-cyan-400/50 px-2.5 py-1.5 text-left text-xs cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">{cust.fullName}</div>
                          <div className="text-[10.5px] font-mono text-slate-400 truncate">
                            {cust.customerCode} · {cust.packageName}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono text-[10.5px]">
                          <div
                            className={
                              online
                                ? 'text-emerald-400 font-semibold'
                                : 'text-rose-400 font-semibold'
                            }
                          >
                            {onu
                              ? `${onu.ponPortId} · ${online ? 'Online' : onu.status}`
                              : online
                              ? 'Online'
                              : 'Offline'}
                          </div>
                          {onu?.rxPowerDbm !== null && onu?.rxPowerDbm !== undefined && (
                            <div className="text-cyan-300">{onu.rxPowerDbm.toFixed(2)} dBm</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Right: OLT INFORMATION (Active ONUs & PON Ports) */}
        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center shrink-0">
                <Wifi className="w-4.5 h-4.5 text-cyan-300" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  OLT INFORMATION (Active ONUs & PON)
                </h2>
                <p className="text-[11px] text-slate-400">
                  কতগুলো অনু Active, Online, Offline ও কোন PON-এ কয়টি চালু আছে
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="px-2.5 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-[11px] font-semibold text-indigo-200 whitespace-nowrap cursor-pointer"
            >
              সব ONU →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('ActiveOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-indigo-500/15 border border-indigo-400/40 p-3 text-left hover:bg-indigo-500/20 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-indigo-200">
                <span>Active অনু</span>
                <Activity className="w-3.5 h-3.5 text-cyan-300" />
              </div>
              <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                {activeCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-300 mt-0.5">
                {activePct.toFixed(1)}% Active
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('OnlineOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 text-left hover:border-emerald-400/50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-400">Online অনু</div>
              <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-1">
                {onlineCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                {onlinePct.toFixed(1)}% Online
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 text-left hover:border-indigo-400/50 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-400">নিবন্ধিত অনু</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                {registeredCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                Registered Total
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('OfflineOnu');
                setLinePage(1);
              }}
              className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 text-left hover:border-rose-400/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Offline / Alarm</span>
                {alarmCount > 0 && <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />}
              </div>
              <div className="text-xl font-bold font-mono text-rose-400 tabular-nums mt-1">
                {offlineCount}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                Alarm {alarmCount} ({alarmPct.toFixed(1)}%)
              </div>
            </button>
          </div>

          {/* PON1 - PON4 Active, Online, Offline, Optical Output & XPON/EPON Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {ponBreakdown.map((pon) => {
              const ponTile = ponPowerById.get(pon.ponId);
              const rm = ponTile?.roadMetrics;
              return (
                <button
                  key={pon.ponId}
                  type="button"
                  onClick={() => {
                    setLinePonFilter((prev) => (prev === pon.ponId ? 'All' : pon.ponId));
                    setLineStatusFilter('All');
                    setLinePage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    linePonFilter === pon.ponId
                      ? 'bg-cyan-500/15 border-cyan-400'
                      : 'bg-[#0A101F] border-slate-800 hover:border-indigo-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="font-semibold text-white">{pon.ponId}</span>
                    <span className="text-cyan-300 font-semibold">
                      Act {pon.active}/{pon.total}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                    On: <span className="text-emerald-300 font-semibold">{pon.online}</span> · Off:{' '}
                    <span className="text-rose-400 font-semibold">{pon.offline}</span>
                    {pon.alarm > 0 && <span className="text-amber-300"> · !{pon.alarm}</span>}
                  </div>
                  <div className="text-[9.5px] font-mono text-slate-300 mt-0.5 tabular-nums">
                    <span className="text-emerald-300">EPON: {pon.eponCount}</span> ·{' '}
                    <span className="text-cyan-300">GPON: {pon.gponCount}</span> ·{' '}
                    <span className="text-violet-300">XPON: {pon.xponCount}</span>
                  </div>
                  <div className="text-[9.5px] font-mono text-cyan-200 mt-1 pt-1 border-t border-slate-800 tabular-nums truncate">
                    {rm && rm.isUp && rm.sfpTxDbm !== null ? (
                      <>
                        Tx {rm.sfpTxDbm > 0 ? '+' : ''}
                        {rm.sfpTxDbm.toFixed(1)} · রোড{' '}
                        {rm.roadExitDbm !== null
                          ? `${rm.roadExitDbm > 0 ? '+' : ''}${rm.roadExitDbm.toFixed(1)}`
                          : '--'}{' '}
                        dBm{rm.txIsEstimated ? ' (Est)' : ''}
                      </>
                    ) : (
                      <span className="text-slate-400">Tx / রোড: --</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      )}

      {/* 4x2 Grid of PON & Uplink Port Status Tiles (Green -> Yellow -> Red vs Custom Thresholds) */}
      {(sectionFilter === 'all' || sectionFilter === 'ports') && (
      <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              PON & Uplink Port Traffic Density Grid (4×2 Status Tiles)
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              লাইভ ট্রাফিক ঘনত্ব বনাম কাস্টম থ্রেশহোল্ড লিমিট অনুযায়ী রঙ পরিবর্তন: Green (&lt;70%) → Yellow (70–99%) → Red (≥100% / Alert)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono">
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400" /> Safe &lt;70%
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400" /> Elevated 70-99%
            </span>
            <span className="inline-flex items-center gap-1 text-rose-300">
              <span className="w-2 h-2 rounded-full bg-rose-500" /> Threshold Exceeded / Down
            </span>
            {onOpenThresholdSettings && (
              <button
                type="button"
                onClick={onOpenThresholdSettings}
                className="px-2.5 py-1 rounded-md bg-[#0F172A] hover:bg-slate-800 text-cyan-200 border border-slate-700/80 cursor-pointer"
              >
                Thresholds
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {portDensityTiles.map((tile) => {
            const tileTheme =
              tile.zone === 'red'
                ? 'bg-gradient-to-br from-rose-500/15 to-[#0A101F] border-rose-500/60 hover:border-rose-400'
                : tile.zone === 'yellow'
                ? 'bg-gradient-to-br from-amber-500/15 to-[#0A101F] border-amber-400/55 hover:border-amber-300'
                : 'bg-gradient-to-br from-emerald-500/12 to-[#0A101F] border-emerald-500/45 hover:border-emerald-400';
            const barTheme =
              tile.zone === 'red'
                ? 'bg-rose-500'
                : tile.zone === 'yellow'
                ? 'bg-amber-400'
                : 'bg-emerald-400';
            const textTheme =
              tile.zone === 'red'
                ? 'text-rose-300'
                : tile.zone === 'yellow'
                ? 'text-amber-300'
                : 'text-emerald-300';

            return (
              <button
                key={tile.port.id}
                type="button"
                onClick={() => onSelectPort?.(tile.port.id)}
                className={`rounded-xl border p-3 text-left transition-all duration-300 cursor-pointer ${tileTheme}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-xs font-bold text-white">
                    {tile.port.label}
                  </span>
                  <span className={`font-mono text-[11px] font-bold tabular-nums ${textTheme}`}>
                    {tile.port.status === 'Down' ? 'DOWN' : `${tile.utilPct}%`}
                  </span>
                </div>

                <div className="mt-1.5 flex items-baseline justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-white font-semibold">
                    {tile.liveMbps.toFixed(0)} Mbps
                  </span>
                  <span className="text-slate-400 text-[10px]">
                    / {tile.effThreshold}M
                  </span>
                </div>

                <div className="mt-2 h-1.5 w-full rounded-full bg-[#0F172A] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barTheme}`}
                    style={{ width: `${Math.min(100, Math.max(4, tile.utilPct))}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-300 tabular-nums gap-1.5">
                  <span className="truncate">
                    {tile.isPon
                      ? `ONUs: ${tile.onlineOnus}/${tile.onuCount}`
                      : tile.port.media}
                    {tile.roadMetrics.displayLengthM > 0
                      ? ` · ${tile.roadMetrics.displayLengthM}m`
                      : !tile.isPon && tile.port.media === 'Fiber'
                      ? ' · --m'
                      : ''}
                  </span>
                  <span className="shrink-0">
                    {tile.isPon ? (
                      <>
                        {tile.roadMetrics.roadExitDbm !== null
                          ? `Out ${tile.roadMetrics.roadExitDbm > 0 ? '+' : ''}${tile.roadMetrics.roadExitDbm.toFixed(1)}`
                          : '--'}
                        {tile.roadMetrics.oltRxDbm !== null
                          ? ` / Rx ${tile.roadMetrics.oltRxDbm.toFixed(1)}`
                          : ''}
                      </>
                    ) : tile.port.media === 'Fiber' ? (
                      <>
                        Tx{' '}
                        {tile.roadMetrics.sfpTxDbm !== null
                          ? `${tile.roadMetrics.sfpTxDbm > 0 ? '+' : ''}${tile.roadMetrics.sfpTxDbm.toFixed(1)}`
                          : '--'}{' '}
                        / Rx{' '}
                        {tile.roadMetrics.oltRxDbm !== null
                          ? tile.roadMetrics.oltRxDbm.toFixed(1)
                          : '--'}
                      </>
                    ) : (
                      'Copper'
                    )}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[9.5px] font-mono text-slate-400 tabular-nums">
                  <span>
                    Ping:{' '}
                    {tile.roadMetrics.pingMs !== null
                      ? `${tile.roadMetrics.pingMs}ms`
                      : 'Timeout'}
                  </span>
                  <span>
                    {tile.isPon && tile.worstRxDbm !== null
                      ? `ONU Min ${tile.worstRxDbm.toFixed(1)}dBm`
                      : tile.port.slotPort}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* OLT PON1-PON4 Output Power & রোডে বের হওয়া পাওয়ার (Dedicated Per-PON Optical Telemetry) */}
      {(sectionFilter === 'all' || sectionFilter === 'ports') && ponRoadPowerTiles.length > 0 && (
        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  OLT PON Output Power &amp; রোডে বের হওয়া পাওয়ার (PON1–PON4)
                </h2>
                <p className="text-[11px] text-slate-400">
                  OLT থেকে প্রতিটি PON পোর্টে কত অপটিক্যাল পাওয়ার বের হয়েছে (SFP Tx dBm/mW), ODF লস বাদে রোডে আউটপুট, ১ম TJ পাওয়ার, রিসিভ, দৈর্ঘ্য ও Ping
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenBandwidthTab && (
                <button
                  type="button"
                  onClick={onOpenBandwidthTab}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#0A101F] hover:bg-slate-800 text-slate-200 border border-slate-700/80 cursor-pointer"
                >
                  PON Heat Map →
                </button>
              )}
              {onOpenSfpTelemetryTab && (
                <button
                  type="button"
                  onClick={onOpenSfpTelemetryTab}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600/25 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-400/45 cursor-pointer"
                >
                  Full SFP &amp; রোড পাওয়ার →
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {ponRoadPowerTiles.map((tile) => {
              const rm = tile.roadMetrics;
              const isUp = tile.port.status === 'Up';
              return (
                <button
                  key={tile.port.id}
                  type="button"
                  onClick={() => onSelectPort?.(tile.port.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-2.5 ${
                    isUp
                      ? 'bg-[#0A101F] border-emerald-500/40 hover:border-cyan-400/60'
                      : 'bg-[#0A101F] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-white truncate">
                        {tile.port.label} · {tile.port.slotPort}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                        ONUs: {tile.onlineOnus}/{tile.onuCount} Online
                        {rm.txIsEstimated ? ' · Optical Budget Est.' : ''}
                      </div>
                    </div>
                    <span
                      className={`text-[10.5px] font-mono font-semibold shrink-0 ${
                        isUp ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      {tile.port.status} ({tile.port.speed})
                    </span>
                  </div>

                  {/* Primary Power Pair: OLT SFP Tx -> রোডে বের হয়েছে */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 font-mono tabular-nums">
                    <div className="rounded-lg bg-[#0F172A] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-[9.5px] text-slate-400">SFP Tx (OLT আউট)</div>
                      <div className="text-sm font-bold text-white mt-0.5">
                        {isUp && rm.sfpTxDbm !== null
                          ? `${rm.sfpTxDbm > 0 ? '+' : ''}${rm.sfpTxDbm.toFixed(2)} dBm`
                          : '--'}
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        {isUp && rm.sfpTxMw !== null ? `${rm.sfpTxMw.toFixed(2)} mW` : 'No Laser'}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#0F172A] border border-cyan-500/35 px-2.5 py-1.5">
                      <div className="text-[9.5px] text-cyan-200">রোডে বের হয়েছে</div>
                      <div className="text-sm font-bold text-cyan-300 mt-0.5">
                        {isUp && rm.roadExitDbm !== null
                          ? `${rm.roadExitDbm > 0 ? '+' : ''}${rm.roadExitDbm.toFixed(2)} dBm`
                          : '--'}
                      </div>
                      <div className="text-[9.5px] text-cyan-200/80">
                        {isUp && rm.roadExitMw !== null
                          ? `${rm.roadExitMw.toFixed(2)} mW (-${rm.odfPatchLossDb.toFixed(1)}dB)`
                          : 'Port Down'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 border-t border-slate-800 text-[10.5px] font-mono tabular-nums">
                    <span className="text-slate-200">
                      ১ম TJ:{' '}
                      {isUp && rm.roadFirstTjDbm !== null
                        ? `${rm.roadFirstTjDbm > 0 ? '+' : ''}${rm.roadFirstTjDbm.toFixed(1)}dBm`
                        : '--'}
                    </span>
                    <span className="text-emerald-300 text-right">
                      OLT Rx: {rm.oltRxDbm !== null ? `${rm.oltRxDbm.toFixed(1)}dBm` : '--'}
                    </span>
                    <span className="text-slate-300">
                      ONU গড়/Min:{' '}
                      {rm.onuAvgRxDbm !== null ? `${rm.onuAvgRxDbm.toFixed(1)}` : '--'}/
                      {rm.onuWorstRxDbm !== null ? `${rm.onuWorstRxDbm.toFixed(1)}` : '--'}
                    </span>
                    <span className="text-cyan-200 text-right">
                      Len: {rm.displayLengthM > 0 ? `${rm.displayLengthM}m` : '0m'}
                    </span>
                    <span className="text-violet-300">
                      ↓{rm.downloadMbps.toFixed(1)} / ↑{rm.uploadMbps.toFixed(1)}M
                    </span>
                    <span
                      className={`text-right ${
                        rm.pingMs === null
                          ? 'text-rose-300'
                          : rm.pingMs > 18
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      Ping {rm.pingMs !== null ? `${rm.pingMs}ms` : 'Timeout'}
                      {tile.port.temperatureC !== null ? ` · ${tile.port.temperatureC.toFixed(0)}°C` : ''}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* OLT Uplinks Complete Information Strip (Length, Power, Bandwidth Down/Up, Ping, TG to TG) */}
      {(sectionFilter === 'all' || sectionFilter === 'ports') && uplinkSummaries.length > 0 && (
        <div className="rounded-xl bg-[#0D1426] border border-cyan-500/35 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-cyan-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  OLT Uplinks Information (Length · Power · Bandwidth DL/UL · Ping · TG to TG)
                </h2>
                <p className="text-[11px] text-slate-400">
                  আপলিংক পোর্টের কেবল দৈর্ঘ্য, অপটিক্যাল পাওয়ার (Tx/Rx dBm), Download/Upload স্পিড, Ping এবং TG-to-TG স্প্যান অবস্থা
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenPortInsights && (
                <button
                  type="button"
                  onClick={() => onOpenPortInsights()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400/60 cursor-pointer"
                >
                  <Activity className="w-3 h-3" />
                  <span>Port Insights</span>
                </button>
              )}
              <button
                type="button"
                onClick={runOverviewUplinkPing}
                disabled={uplinkPinging}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#0A101F] hover:bg-slate-800 text-cyan-200 border border-slate-700/80 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${uplinkPinging ? 'animate-spin' : ''}`} />
                <span>Ping Uplinks</span>
              </button>
              {onOpenSfpTelemetryTab && (
                <button
                  type="button"
                  onClick={onOpenSfpTelemetryTab}
                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600/25 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-400/45 cursor-pointer"
                >
                  Full Uplink &amp; TG-TG View →
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {uplinkSummaries
              .filter((u) => u.isFiber || u.isUp)
              .map((u) => (
                <button
                  key={u.port.id}
                  type="button"
                  onClick={() => onSelectPort?.(u.port.id)}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-2 ${
                    u.isUp
                      ? 'bg-[#0A101F] border-emerald-500/40 hover:border-cyan-400/60'
                      : 'bg-[#0A101F] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-white truncate">
                        {u.port.label} · {u.port.slotPort}
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate">{u.peerName}</div>
                    </div>
                    <span
                      className={`text-[10.5px] font-mono font-semibold shrink-0 ${
                        u.isUp ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {u.port.status} ({u.port.speed})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1.5 border-t border-slate-800 text-[10.5px] font-mono tabular-nums">
                    <span className="text-emerald-300">↓DL {u.downloadMbps.toFixed(1)}M</span>
                    <span className="text-amber-300 text-right">↑UL {u.uploadMbps.toFixed(1)}M</span>
                    <span className="text-slate-200 truncate">
                      {u.isFiber
                        ? `Tx ${
                            u.txPowerDbm !== null
                              ? `${u.txPowerDbm > 0 ? '+' : ''}${u.txPowerDbm.toFixed(2)}`
                              : '--'
                          } / Rx ${
                            u.rxPowerDbm !== null ? u.rxPowerDbm.toFixed(2) : '--'
                          }dBm`
                        : 'Copper'}
                    </span>
                    <span className="text-cyan-200 text-right font-semibold">
                      Len{' '}
                      {u.lengthMeters > 0
                        ? `${u.lengthMeters}m${u.lengthSource === 'optical-estimated' ? ' (Est)' : ''}`
                        : 'Not Set'}
                    </span>
                    <span
                      className={
                        u.pingMs === null
                          ? 'text-rose-300'
                          : u.pingMs > 18
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      Ping {u.pingMs !== null ? `${u.pingMs}ms` : 'Timeout'}
                    </span>
                    <span
                      className={`text-right ${
                        u.faultSpanCount > 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {u.tgBoxes.length > 0
                        ? `TG -${u.totalTgLossDb.toFixed(2)}dB`
                        : 'Standby'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate" title={u.tgPathSummary}>
                    {u.tgPathSummary}
                  </div>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Auto-Synced Billing Web Portal Dashboard Cards */}
      {(sectionFilter === 'all' || sectionFilter === 'summary') && (billingSummary || !isDemoDataset) && (
        <BillingPortalSummaryCards
          summary={billingSummary}
          customers={customers}
          primaryCustomerUrl={primaryCustomerUrl}
          autoSyncEnabled={autoSyncStatus?.enabled}
          autoSyncIntervalSec={autoSyncStatus?.intervalSec}
          autoSyncing={autoSyncStatus?.syncing}
          lastSyncedAt={autoSyncStatus?.lastSyncedAt}
          hideFinancials={!canViewFinancials}
          readOnly={readOnly}
          onTriggerSyncNow={readOnly ? undefined : onTriggerSyncNow}
          onFilterActive={onOpenCustomers}
          onFilterOnline={onOpenCustomers}
          onFilterOffline={onOpenCustomers}
          onFilterDue={onOpenCustomers}
          onFilterSuspended={onOpenCustomers}
          onFilterAll={onOpenCustomers}
        />
      )}

      {/* Upper 3-Column Telemetry Grid */}
      {(sectionFilter === 'all' || sectionFilter === 'alarms') && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Column: Power/FAN + CPU/Memory/Temperature */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Power & FAN Panel */}
          <div className="rounded-xl bg-[#0D1426] border border-slate-800 px-3.5 py-4 sm:px-5 sm:py-5 grid grid-cols-2 gap-3">
            {/* Power */}
            <div className="flex flex-col items-center pr-2 sm:pr-3 border-r border-slate-800">
              <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3.5 text-center sm:text-left">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5 sm:w-6 sm:h-6 text-amber-400" />
                </div>
                <div className="text-xs space-y-1">
                  <div className="text-slate-400">
                    {lang === 'en' ? 'Count:' : 'সংখ্যা:'}{' '}
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      {systemInfo.powerCount} pcs
                    </span>
                  </div>
                  <div className="text-slate-400">
                    {lang === 'en' ? 'State:' : 'অবস্থা:'}{' '}
                    <span className="font-medium text-white">{systemInfo.powerState}</span>
                  </div>
                </div>
              </div>
              <span className="text-xs text-slate-300 mt-2.5">
                {lang === 'en' ? 'Power' : 'পাওয়ার'}
              </span>
            </div>

            {/* FAN */}
            <div className="flex flex-col items-center pl-2 sm:pl-3">
              <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3.5 text-center sm:text-left">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
                  <Fan className="w-5 h-5 sm:w-6 sm:h-6 text-cyan-400 animate-spin" style={{ animationDuration: '5s' }} />
                </div>
                <div className="text-xs space-y-1">
                  <div className="text-slate-400">
                    {lang === 'en' ? 'Count:' : 'সংখ্যা:'}{' '}
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      {systemInfo.fanCount} pcs
                    </span>
                  </div>
                  <div className="text-slate-400">
                    {lang === 'en' ? 'State:' : 'অবস্থা:'}{' '}
                    <span className="font-medium text-white">{systemInfo.fanState}</span>
                  </div>
                </div>
              </div>
              <span className="text-xs text-slate-300 mt-2.5">
                {lang === 'en' ? 'FAN' : 'ফ্যান'}
              </span>
            </div>
          </div>

          {/* CPU, Memory & Temperature Panel */}
          <div className="flex-1 rounded-xl bg-[#0D1426] border border-slate-800 px-3 py-4 sm:px-5 sm:py-5 grid grid-cols-3 sm:flex items-center justify-around gap-2 sm:gap-3">
            <CircularGauge
              percent={systemInfo.cpuPercent}
              label="CPU"
              color="#E2E8F0"
            />
            <CircularGauge
              percent={systemInfo.memoryPercent}
              label={lang === 'en' ? 'Memory' : 'মেমরি'}
              sublabel={`${systemInfo.memoryFreeMb}/${systemInfo.memoryTotalMb}MB free`}
              color="#A855F7"
            />
            <div className="flex justify-center">
              <ThermometerGauge
                tempC={systemInfo.temperatureC}
                label={lang === 'en' ? 'Temperature' : 'তাপমাত্রা'}
              />
            </div>
          </div>
        </div>

        {/* Center Column: Overview of ONU */}
        <div className="lg:col-span-4 rounded-xl bg-[#0D1426] border border-slate-800 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[14.5px] font-semibold text-white">
              {lang === 'en' ? 'Overview of ONU' : 'ওএনইউ সারসংক্ষেপ'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              {lang === 'en' ? 'Manage →' : 'তালিকা →'}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-5 my-auto py-2">
            {/* Concentric Multi-Ring Donut */}
            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
              <svg className="w-36 h-36 -rotate-90" viewBox="0 0 136 136" aria-hidden="true">
                {ringSpecs.map((ring) => {
                  const circ = 2 * Math.PI * ring.r;
                  const dash = circ - (Math.min(100, ring.pct) / 100) * circ;
                  return (
                    <g key={ring.r}>
                      <circle
                        cx="68"
                        cy="68"
                        r={ring.r}
                        fill="none"
                        stroke="#1E293B"
                        strokeWidth="7"
                      />
                      <circle
                        cx="68"
                        cy="68"
                        r={ring.r}
                        fill="none"
                        stroke={ring.color}
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={dash}
                        className="transition-all duration-500"
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="absolute text-center">
                <div className="text-[15px] font-semibold font-mono text-white tabular-nums">
                  {onlinePct.toFixed(2)}%
                </div>
              </div>
            </div>

            {/* ONU Metric Breakdown List */}
            <div className="flex-1 w-full space-y-2 text-[13px]">
              <button
                type="button"
                onClick={() => onNavigateToOnus('All')}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-slate-300">
                  <Radio className="w-3.5 h-3.5 text-indigo-300" />
                  <span>{lang === 'en' ? 'Registered' : 'নিবন্ধিত'}</span>
                </span>
                <span className="font-mono text-slate-400">-</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {registeredCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateToOnus('Online')}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border border-sky-500/45 bg-sky-500/15 hover:bg-sky-500/20 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-white">
                  <span className="w-1.5 h-3.5 rounded-xs bg-emerald-400" />
                  <span>{lang === 'en' ? 'Online' : 'অনলাইন'}</span>
                </span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {onlinePct.toFixed(2)}%
                </span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {onlineCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateToOnus('Online')}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-slate-300">
                  <span className="w-1.5 h-3.5 rounded-xs bg-indigo-500" />
                  <span>{lang === 'en' ? 'Active' : 'সক্রিয়'}</span>
                </span>
                <span className="font-mono text-slate-300 tabular-nums">
                  {activePct.toFixed(2)}%
                </span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {activeCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateToOnus('Alarm')}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-slate-300">
                  <span className="w-1.5 h-3.5 rounded-xs bg-purple-500" />
                  <span>{lang === 'en' ? 'Alarm' : 'অ্যালার্ম'}</span>
                </span>
                <span className="font-mono text-slate-300 tabular-nums">
                  {alarmPct.toFixed(2)}%
                </span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {alarmCount}
                </span>
              </button>
            </div>
          </div>

          <div className="mt-2 pt-2.5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => onOpenCustomers?.()}
              className="flex items-center justify-between rounded-md bg-[#0A101F] border border-slate-800 hover:border-emerald-400/50 px-2.5 py-1.5 text-left cursor-pointer"
            >
              <span className="text-slate-400">এক্টিভ লাইন (সদস্য)</span>
              <span className="font-semibold text-emerald-300 tabular-nums">
                {activeLinesCount}/{totalCustomers}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLineStatusFilter('ActiveOnu');
                setLinePage(1);
              }}
              className="flex items-center justify-between rounded-md bg-[#0A101F] border border-slate-800 hover:border-cyan-400/50 px-2.5 py-1.5 text-left cursor-pointer"
            >
              <span className="text-slate-400">Active অনু (OLT)</span>
              <span className="font-semibold text-cyan-300 tabular-nums">
                {activeCount}/{registeredCount}
              </span>
            </button>
          </div>
        </div>

        {/* Right Column: Live Rate Area Chart */}
        <div className="lg:col-span-4 rounded-xl bg-[#0D1426] border border-slate-800 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-[14.5px] font-semibold text-white">
              {lang === 'en' ? 'Rate' : 'ট্রাফিক রেট'}
            </h2>
            <div className="flex items-center gap-4 text-[11px] font-mono">
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="w-3 h-0.5 bg-cyan-400 rounded-full" />
                TX
              </span>
              <span className="flex items-center gap-1.5 text-slate-300">
                <span className="w-3 h-0.5 bg-violet-400 rounded-full" />
                RX
              </span>
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-400 mb-1">Unit: Mbps</div>

          <div className="relative w-full">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-44 overflow-visible"
              onMouseLeave={() => setHoveredRateIdx(null)}
            >
              <defs>
                <linearGradient id="rx_area_fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.03" />
                </linearGradient>
              </defs>

              {/* Y Grid Lines */}
              {[0, 0.2, 0.4, 0.6, 0.8, 1].map((ratio) => {
                const yVal = Math.round(ratio * rateMaxY);
                const y = padT + innerH - ratio * innerH;
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="#1E293B"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 5}
                      y={y + 3}
                      textAnchor="end"
                      fill="#94A3B8"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {yVal}
                    </text>
                  </g>
                );
              })}

              {/* RX Area & Line */}
              <path d={rxAreaPath} fill="url(#rx_area_fill)" />
              <path d={rxLinePath} fill="none" stroke="#A855F7" strokeWidth="1.75" />

              {/* TX Line */}
              <path d={txLinePath} fill="none" stroke="#38BDF8" strokeWidth="1.5" />

              {/* X-axis sparse timestamps */}
              {trafficSeries.map((pt, i) => {
                if (i % 4 !== 0 && i !== trafficSeries.length - 1) return null;
                const x = getRateCoords(0, i).x;
                return (
                  <text
                    key={`${pt.time}-${i}`}
                    x={x}
                    y={chartH - 4}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pt.time}
                  </text>
                );
              })}

              {/* Hover Crosshair & Hit Areas */}
              {hoveredRateIdx !== null && trafficSeries[hoveredRateIdx] && (
                <g>
                  <line
                    x1={rxPoints[hoveredRateIdx].x}
                    y1={padT}
                    x2={rxPoints[hoveredRateIdx].x}
                    y2={padT + innerH}
                    stroke="#6366F1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={rxPoints[hoveredRateIdx].x}
                    cy={rxPoints[hoveredRateIdx].y}
                    r="3.5"
                    fill="#A855F7"
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={txPoints[hoveredRateIdx].x}
                    cy={txPoints[hoveredRateIdx].y}
                    r="3.5"
                    fill="#38BDF8"
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                </g>
              )}

              {trafficSeries.map((_, i) => {
                const sliceW = innerW / Math.max(1, trafficSeries.length - 1);
                const x = padL + i * sliceW - sliceW / 2;
                return (
                  <rect
                    key={i}
                    x={Math.max(padL, x)}
                    y={padT}
                    width={sliceW}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredRateIdx(i)}
                  />
                );
              })}
            </svg>

            {hoveredRateIdx !== null && trafficSeries[hoveredRateIdx] && (
              <div className="absolute top-1 right-2 rounded-lg bg-[#0A101F]/95 border border-slate-700/80 px-2.5 py-1.5 text-[11px] font-mono tabular-nums pointer-events-none shadow-lg">
                <div className="text-slate-300">{trafficSeries[hoveredRateIdx].time}</div>
                <div className="text-violet-300">
                  RX: {trafficSeries[hoveredRateIdx].rxMbps.toFixed(2)} Mbps
                </div>
                <div className="text-cyan-300">
                  TX: {trafficSeries[hoveredRateIdx].txMbps.toFixed(2)} Mbps
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Direct ONU MAC Quick Audit Bar */}
      {(sectionFilter === 'all' || sectionFilter === 'directory') && onAuditOnu && (
        <div className="rounded-xl bg-[#0D1426] border border-slate-800 px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="font-semibold text-white">Direct ONU MAC Auditor:</span>
            <span className="text-slate-400">
              যে কোনো অনুর MAC লিখে বা সিলেক্ট করে পাওয়ার, মিটার, আপ/ডাউন স্পিড ও ট্রাফিক লস অডিট করুন
            </span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = quickMacQuery.trim().toLowerCase();
              const matched = q
                ? onus.find(
                    (o) =>
                      o.mac.toLowerCase().includes(q) ||
                      o.name.toLowerCase().includes(q) ||
                      o.sn.toLowerCase().includes(q)
                  )
                : onus[0];
              if (matched) onAuditOnu(matched.id);
            }}
            className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto"
          >
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickMacQuery}
                onChange={(e) => setQuickMacQuery(e.target.value)}
                placeholder="Enter ONU MAC (e.g. E0:67:B3:12:01:A4)"
                className="w-full rounded-lg bg-[#0A101F] border border-slate-700/80 pl-8 pr-3 py-1.5 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) onAuditOnu(e.target.value);
              }}
              className="w-full sm:w-auto sm:max-w-[240px] rounded-lg bg-[#0A101F] border border-slate-700/80 px-3 py-1.5 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-400"
            >
              <option value="">Quick Pick ONU MAC...</option>
              {onus.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.mac} ({o.ponPortId} · {o.name})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
            >
              Audit MAC
            </button>
          </form>
        </div>
      )}

      {/* All ONUs & Lines Live Directory (Right on Overview - Tap any row for RX/TX/Length/TJ/Splitter Faults) */}
      {(sectionFilter === 'all' || sectionFilter === 'directory') && (
      <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14.5px] font-semibold text-white">
              সকল অনুর ও লাইনের তথ্য ({onus.length} ONUs) — যে কোনো লাইনে চাপ দিন
            </h2>
            <p className="text-xs text-slate-400">
              অনুর ওপর চাপ দিলে RX, TX, Length, অনুর পাওয়ার, কোথায় পাওয়ার হাই, কোন TJ ও Splitter-এ পাওয়ার কত সব দেখাবে
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSyncModal && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Excel / Sync OLT + Billing</span>
              </button>
            )}
            {onOpenHomeSystems && (
              <button
                type="button"
                onClick={onOpenHomeSystems}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                <span>Home Systems ({onus.length}) →</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateToOnus('All')}
              className="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-xs text-slate-200 border border-slate-700/80 cursor-pointer"
            >
              Manage ONUs
            </button>
          </div>
        </div>

        {/* Search, PON Filter, Status Filter & Fault Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={linePonFilter}
              onChange={(e) => {
                setLinePonFilter(e.target.value);
                setLinePage(1);
              }}
              className="w-full sm:w-auto rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-white"
            >
              <option value="All">All 4 PON ({onus.length})</option>
              {['PON1', 'PON2', 'PON3', 'PON4'].map((p) => (
                <option key={p} value={p}>
                  {p} ({onus.filter((o) => o.ponPortId === p).length})
                </option>
              ))}
            </select>
            <select
              value={lineStatusFilter}
              onChange={(e) => {
                setLineStatusFilter(
                  e.target.value as
                    | 'All'
                    | 'ActiveOnu'
                    | 'OnlineOnu'
                    | 'OfflineOnu'
                    | 'ActiveCustomer'
                    | 'BillingActiveCustomer'
                    | 'OfflineCustomer'
                );
                setLinePage(1);
              }}
              className="w-full sm:w-auto rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-white"
            >
              <option value="All">সব লাইন ও অনু ({onus.length})</option>
              <option value="ActiveOnu">Active অনু ({activeCount})</option>
              <option value="OnlineOnu">Online অনু ({onlineCount})</option>
              <option value="OfflineOnu">Offline / LOS অনু ({offlineCount})</option>
              <option value="ActiveCustomer">Online সদস্য লাইন ({activeLinesCount})</option>
              <option value="BillingActiveCustomer">Active সদস্য ({activeBillingCustomersCount})</option>
              <option value="OfflineCustomer">Offline সদস্য লাইন ({closedLinesCount})</option>
            </select>
            <select
              value={lineTechFilter}
              onChange={(e) => {
                setLineTechFilter(e.target.value as 'All' | 'XPON' | 'EPON' | 'GPON');
                setLinePage(1);
              }}
              className="w-full sm:w-auto rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-cyan-200 font-mono"
            >
              <option value="All">
                All Tech (EPON {techCounts.epon} · GPON {techCounts.gpon} · XPON {techCounts.xpon})
              </option>
              <option value="EPON">EPON ({techCounts.epon})</option>
              <option value="GPON">GPON ({techCounts.gpon})</option>
              <option value="XPON">XPON ({techCounts.xpon})</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setLineFaultOnly((v) => !v);
                setLinePage(1);
              }}
              className={`w-full sm:w-auto px-3 py-1.5 rounded-lg border cursor-pointer font-medium ${
                lineFaultOnly
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#0A101F] border-slate-700/80 text-slate-300 hover:text-white'
              }`}
            >
              {lineFaultOnly ? '✓ Only Problem / High Loss' : 'Show Problem Lines Only'}
            </button>
          </div>

          <div className="relative w-full lg:w-56">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lineSearch}
              onChange={(e) => {
                setLineSearch(e.target.value);
                setLinePage(1);
              }}
              placeholder="Search name, MAC, area..."
              className="w-full rounded-lg bg-[#0A101F] border border-slate-700/80 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Mobile Card-Based Grid for ONUs & Lines (< md) */}
        <div className="md:hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {pagedOverviewOnus.length === 0 ? (
            <div className="sm:col-span-2 rounded-lg bg-[#0A101F] border border-slate-800 py-8 px-4 text-center text-xs text-slate-400">
              {onus.length === 0
                ? 'কোনো ONU বা পুরনো ডেটা নেই। উপরের "Sync OLT + Billing" বা "OLT & Customers Web একসাথে দেখুন" ব্যবহার করে নতুন লাইভ তথ্য যুক্ত করুন।'
                : 'কোনো ONU বা লাইন ফিল্টারের সাথে মিলেনি।'}
            </div>
          ) : (
            pagedOverviewOnus.map((onu) => {
              const cust = customerByOnuId.get(onu.id);
              const tech = resolveOnuPonTechnology(onu, systemInfo.model);
              const online = cust ? isMemberOnline(cust, onu) : false;
              return (
                <div
                  key={`mobile-${onu.id}`}
                  onClick={() => (onInspectLine ? onInspectLine(onu) : onAuditOnu?.(onu.id))}
                  className="rounded-xl bg-[#0A101F] border border-slate-800 hover:border-cyan-400/60 p-3 space-y-2 text-xs cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                          {onu.ponPortId} / {onu.onuIndex}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9.5px] font-semibold border ${getPonTechBadgeClass(
                            tech
                          )}`}
                        >
                          {tech}
                        </span>
                      </div>
                      <div className="font-medium text-white truncate mt-0.5">{onu.name}</div>
                      <div className="font-mono text-[10.5px] text-cyan-300 truncate">{onu.mac}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-semibold ${
                          onu.status === 'Online'
                            ? 'text-emerald-400'
                            : onu.status === 'LOS'
                            ? 'text-rose-400'
                            : onu.status === 'Dying Gasp'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {onu.status}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {Math.round(onu.distanceKm * 1000).toLocaleString()} m
                      </div>
                    </div>
                  </div>

                  {cust && (
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800 text-[11px]">
                      <span className="text-white truncate">{cust.fullName}</span>
                      <span
                        className={`font-mono shrink-0 ${
                          online
                            ? 'text-emerald-400 font-semibold'
                            : cust.billingStatus === 'Due'
                            ? 'text-amber-300 font-semibold'
                            : 'text-rose-400 font-semibold'
                        }`}
                      >
                        {online ? 'Online' : cust.billingStatus} · ৳{cust.monthlyFeeBdt}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-800 text-[10.5px] font-mono tabular-nums">
                    <div>
                      <div className="text-[9.5px] text-slate-400">RX / TX</div>
                      <div
                        className={
                          onu.rxPowerDbm === null || onu.rxPowerDbm < -25
                            ? 'text-rose-400 font-semibold'
                            : 'text-emerald-300'
                        }
                      >
                        {onu.rxPowerDbm !== null ? onu.rxPowerDbm.toFixed(1) : 'LOS'} /{' '}
                        {onu.txPowerDbm !== null ? onu.txPowerDbm : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] text-slate-400">Split / TJ</div>
                      <div className="text-slate-300">
                        {onu.splitterRatio} · {onu.tjCount} TJ
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[9.5px] text-slate-400">Down / Up</div>
                      <div className="text-cyan-200">
                        ↓{onu.rxMbps.toFixed(1)} ↑{onu.txMbps.toFixed(1)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-300">
                <th className="py-2 pr-3 whitespace-nowrap">PON / ID</th>
                <th className="py-2 pr-3 whitespace-nowrap">Customer & Billing</th>
                <th className="py-2 pr-3 whitespace-nowrap">ONU & MAC</th>
                <th className="py-2 pr-3 whitespace-nowrap">Status</th>
                <th className="py-2 pr-3 whitespace-nowrap text-right">RX / TX (dBm)</th>
                <th className="py-2 pr-3 whitespace-nowrap text-right">Length</th>
                <th className="py-2 pr-3 whitespace-nowrap">Splitter / TJ</th>
                <th className="py-2 pr-3 whitespace-nowrap text-right">Down / Up</th>
                <th className="py-2 whitespace-nowrap text-right">Line Faults</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {pagedOverviewOnus.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    {onus.length === 0
                      ? 'কোনো ONU বা পুরনো ডেটা নেই। উপরের "Sync OLT + Billing" বা "OLT & Customers Web একসাথে দেখুন" ব্যবহার করে নতুন লাইভ তথ্য যুক্ত করুন।'
                      : 'কোনো ONU বা লাইন ফিল্টারের সাথে মিলেনি।'}
                  </td>
                </tr>
              ) : (
                pagedOverviewOnus.map((onu) => {
                  const cust = customerByOnuId.get(onu.id);
                  const rowTech = resolveOnuPonTechnology(onu, systemInfo.model);
                  return (
                  <tr
                    key={onu.id}
                    onClick={() => (onInspectLine ? onInspectLine(onu) : onAuditOnu?.(onu.id))}
                    className="hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                      <div>
                        {onu.ponPortId} / {onu.onuIndex}
                      </div>
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold border ${getPonTechBadgeClass(
                          rowTech
                        )}`}
                      >
                        {rowTech}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      {cust ? (() => {
                        const online = isMemberOnline(cust, onu);
                        return (
                          <div>
                            <div className="font-medium text-white">{cust.fullName}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {cust.customerCode} · ৳{cust.monthlyFeeBdt} ·{' '}
                              <span
                                className={
                                  online
                                    ? 'text-emerald-400 font-semibold'
                                    : cust.billingStatus === 'Due'
                                    ? 'text-amber-300 font-semibold'
                                    : 'text-rose-400 font-semibold'
                                }
                              >
                                {online
                                  ? 'Online'
                                  : `Offline (${onu.status !== 'Online' ? onu.status : cust.billingStatus})`}
                              </span>
                            </div>
                          </div>
                        );
                      })() : (
                        <span className="text-[11px] text-slate-500">No Billing Linked</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-white">{onu.name}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onInspectLine) onInspectLine(onu);
                          else onAuditOnu?.(onu.id);
                        }}
                        title="MAC চাপুন: Length, Power, Ping, Down/Up, TJ Power, Fiber ও Splitter সমস্যা"
                        className="text-[11px] font-mono text-cyan-300 hover:text-cyan-200 hover:underline font-semibold cursor-pointer"
                      >
                        {onu.mac}
                      </button>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          onu.status === 'Online'
                            ? 'text-emerald-400'
                            : onu.status === 'LOS'
                            ? 'text-rose-400'
                            : onu.status === 'Dying Gasp'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {onu.status}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {onu.status !== 'Online' && onu.offlineReason
                          ? onu.offlineReason
                          : `${onu.uptime}${onu.temperatureC !== null ? ` · ${onu.temperatureC}°C` : ''}`}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                      <span
                        className={
                          onu.rxPowerDbm === null || onu.rxPowerDbm < -25
                            ? 'text-rose-400 font-semibold'
                            : 'text-emerald-300'
                        }
                      >
                        {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)}` : 'LOS'}
                      </span>{' '}
                      <span className="text-slate-400">
                        / {onu.txPowerDbm !== null ? `${onu.txPowerDbm}` : '--'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-white whitespace-nowrap tabular-nums">
                      {Math.round(onu.distanceKm * 1000).toLocaleString()} m
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                      {onu.splitterRatio} · {onu.tjCount} TJ
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap tabular-nums">
                      <span className="inline-flex items-center gap-0.5 text-violet-300">
                        <ArrowDown className="w-3 h-3" />
                        {onu.rxMbps.toFixed(1)}
                      </span>
                      <span className="text-slate-500 mx-1">/</span>
                      <span className="inline-flex items-center gap-0.5 text-cyan-300">
                        <ArrowUp className="w-3 h-3" />
                        {onu.txMbps.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <span className="px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 font-medium">
                        সমস্যা ও পাওয়ার →
                      </span>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs text-slate-400">
          <div className="font-mono tabular-nums">
            Showing {filteredOverviewOnus.length === 0 ? 0 : (safeLinePage - 1) * LINE_PAGE_SIZE + 1}–
            {Math.min(safeLinePage * LINE_PAGE_SIZE, filteredOverviewOnus.length)} of{' '}
            <span className="text-white font-semibold">{filteredOverviewOnus.length}</span> ONUs
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeLinePage <= 1}
              onClick={() => setLinePage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 disabled:opacity-40 text-white cursor-pointer"
            >
              Prev
            </button>
            <span className="px-2 font-mono text-white tabular-nums">
              {safeLinePage} / {totalLinePages}
            </span>
            <button
              type="button"
              disabled={safeLinePage >= totalLinePages}
              onClick={() => setLinePage((p) => Math.min(totalLinePages, p + 1))}
              className="px-2.5 py-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 disabled:opacity-40 text-white cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Fiber Health Alerts (Sudden Rx Drop > 3 dBm within 5m or Sudden LOS) */}
      {(sectionFilter === 'all' || sectionFilter === 'alarms') && (() => {
        const activeFiberAlerts = fiberHealthAlerts.filter((a) => !a.acknowledged);
        return (
          <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className={`w-4 h-4 ${
                    activeFiberAlerts.length > 0 ? 'text-rose-400 animate-pulse' : 'text-emerald-400'
                  }`}
                />
                <h2 className="text-[14.5px] font-semibold text-white">
                  {lang === 'en'
                    ? 'Fiber Health Alerts (5-Min Sudden Rx Drop > 3 dBm / LOS)'
                    : 'ফাইবার হেলথ অ্যালার্ট (৫ মিনিটে Rx > 3 dBm ড্রপ বা LOS)'}
                </h2>
              </div>
              <span
                className={`text-[11px] font-mono px-2.5 py-0.5 rounded-md border ${
                  activeFiberAlerts.length > 0
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-semibold'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                }`}
              >
                {activeFiberAlerts.length > 0
                  ? `${activeFiberAlerts.length} Active Fiber Drop Alert${
                      activeFiberAlerts.length > 1 ? 's' : ''
                    }`
                  : 'All PON Fibers Stable (5-min Telemetry Monitor Active)'}
              </span>
            </div>

            {activeFiberAlerts.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {activeFiberAlerts.slice(0, 6).map((alert) => {
                  const targetOnu = onus.find((o) => o.id === alert.onuId);
                  return (
                    <div
                      key={alert.id}
                      className={`rounded-xl p-3.5 border flex flex-col justify-between gap-2.5 ${
                        alert.severity === 'critical'
                          ? 'bg-rose-950/35 border-rose-500/45'
                          : 'bg-amber-950/30 border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                alert.severity === 'critical'
                                  ? 'bg-rose-500 text-white'
                                  : 'bg-amber-500 text-slate-950'
                              }`}
                            >
                              {alert.severity}
                            </span>
                            <span className="font-semibold text-white">{alert.onuName}</span>
                            <span className="font-mono text-[10.5px] text-cyan-300">
                              {alert.ponPortId}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-400 mt-1">
                            MAC: {alert.onuMac} · Distance: {alert.distanceMeters} m · {alert.detectedAt}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-rose-300 font-bold">
                            -{alert.dropDbm.toFixed(2)} dBm drop
                          </div>
                          <div className="text-[10.5px] text-slate-300">
                            {alert.previousRxDbm.toFixed(2)} →{' '}
                            {alert.currentRxDbm <= -34 ? 'LOS' : `${alert.currentRxDbm.toFixed(2)} dBm`}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                        <span className="text-[11px] text-amber-200">{alert.reason}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <WhatsAppFaultShareButton
                            compact
                            label="WhatsApp Group"
                            reportInput={{
                              onu: targetOnu || null,
                              customer: targetOnu ? customerByOnuId.get(targetOnu.id) || null : null,
                              fiberAlert: alert,
                            }}
                          />
                          {targetOnu && onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(targetOnu)}
                              className="px-2.5 py-1 rounded bg-violet-600/85 hover:bg-violet-500 text-white font-medium cursor-pointer"
                            >
                              Inspect Line
                            </button>
                          )}
                          {onAuditOnu && (
                            <button
                              type="button"
                              onClick={() => onAuditOnu(alert.onuId)}
                              className="px-2.5 py-1 rounded bg-cyan-600/85 hover:bg-cyan-500 text-white font-medium cursor-pointer"
                            >
                              Fiber Audit
                            </button>
                          )}
                          {onAcknowledgeFiberAlert && (
                            <button
                              type="button"
                              onClick={() => onAcknowledgeFiberAlert(alert.id)}
                              className="px-2.5 py-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 cursor-pointer"
                            >
                              Acknowledge
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Lower 2-Column Alarm Grid */}
      {(sectionFilter === 'all' || sectionFilter === 'alarms') && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Bottom-Left: Active Alarms Table */}
        <div className="lg:col-span-8 rounded-xl bg-[#0D1426] border border-slate-800 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14.5px] font-semibold text-white">
              {lang === 'en' ? 'Alarm' : 'সক্রিয় অ্যালার্ম'}
            </h2>
            <button
              type="button"
              onClick={() => setShowAllAlarmsModal(true)}
              className="text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {lang === 'en' ? 'More' : 'সব দেখুন'}
            </button>
          </div>

          {/* Mobile Card View for Active Alarms (< md) */}
          <div className="md:hidden space-y-2">
            {visibleAlarms.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No active alarms. All EPON / GPON / XPON links and optical transceivers nominal.
              </div>
            ) : (
              visibleAlarms.map((alarm) => (
                <button
                  key={`mobile-${alarm.id}`}
                  type="button"
                  onClick={() => setSelectedAlarm(alarm)}
                  className={`w-full text-left rounded-lg bg-[#0A101F] border border-slate-800 p-3 space-y-1 text-xs cursor-pointer ${
                    alarm.acknowledged ? 'opacity-55' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        alarm.level === 'Critical'
                          ? 'text-rose-400'
                          : alarm.level === 'Major'
                          ? 'text-fuchsia-400'
                          : alarm.level === 'Minor'
                          ? 'text-violet-300'
                          : 'text-amber-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          alarm.level === 'Critical'
                            ? 'bg-rose-500'
                            : alarm.level === 'Major'
                            ? 'bg-fuchsia-500'
                            : alarm.level === 'Minor'
                            ? 'bg-violet-500'
                            : 'bg-amber-400'
                        }`}
                      />
                      <span>{alarm.level} · {alarm.deviceType}</span>
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-300 tabular-nums">
                      {alarm.time}
                    </span>
                  </div>
                  <div className="text-white font-medium">{alarm.name}</div>
                  <div className="font-mono text-[11px] text-slate-400 truncate">{alarm.source}</div>
                </button>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[12px] font-medium text-slate-200">
                  <th className="py-2 pr-3 whitespace-nowrap">Level</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Alarm name</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Device type</th>
                  <th className="py-2 pr-3 whitespace-nowrap">Alarm source</th>
                  <th className="py-2 whitespace-nowrap text-right">Alarm time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-[12px]">
                {visibleAlarms.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No active alarms. All EPON / GPON / XPON links and optical transceivers nominal.
                    </td>
                  </tr>
                ) : (
                  visibleAlarms.map((alarm) => (
                    <tr
                      key={alarm.id}
                      onClick={() => setSelectedAlarm(alarm)}
                      className={`hover:bg-white/[0.04] transition-colors cursor-pointer ${
                        alarm.acknowledged ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            alarm.level === 'Critical'
                              ? 'text-rose-400'
                              : alarm.level === 'Major'
                              ? 'text-fuchsia-400'
                              : alarm.level === 'Minor'
                              ? 'text-violet-300'
                              : 'text-amber-300'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              alarm.level === 'Critical'
                                ? 'bg-rose-500'
                                : alarm.level === 'Major'
                                ? 'bg-fuchsia-500'
                                : alarm.level === 'Minor'
                                ? 'bg-violet-500'
                                : 'bg-amber-400'
                            }`}
                          />
                          <span>{alarm.level}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-100 max-w-[230px] truncate">
                        {alarm.name}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-300 whitespace-nowrap">
                        {alarm.deviceType}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11.5px] text-slate-300 max-w-[220px] truncate tabular-nums">
                        {alarm.source}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[11.5px] text-slate-300 whitespace-nowrap tabular-nums">
                        {alarm.time}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom-Right: Alarm Trend Chart */}
        <div className="lg:col-span-4 rounded-xl bg-[#0D1426] border border-slate-800 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[14.5px] font-semibold text-white">
              {lang === 'en' ? 'Alarm Trend' : 'অ্যালার্ম ট্রেন্ড'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 text-[11px] text-slate-300 mb-2">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-rose-500" /> Critical
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-fuchsia-400" /> Major
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-violet-400" /> Minor
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-amber-400" /> Warning
            </span>
          </div>

          <div className="relative w-full">
            <svg
              viewBox={`0 0 ${trendW} ${trendH}`}
              className="w-full h-40 overflow-visible"
              onMouseLeave={() => setHoveredTrendIdx(null)}
            >
              {[0, 2, 4, 6, 8, 10].map((val) => {
                const y = padT + tInnerH - (val / trendMaxY) * tInnerH;
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={trendW - padR}
                      y2={y}
                      stroke="#1E293B"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 5}
                      y={y + 3}
                      textAnchor="end"
                      fill="#94A3B8"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <path d={buildTrendPath('minor')} fill="none" stroke="#A78BFA" strokeWidth="1.8" />
              <path d={buildTrendPath('warning')} fill="none" stroke="#FBBF24" strokeWidth="1.5" />
              <path d={buildTrendPath('major')} fill="none" stroke="#E879F9" strokeWidth="1.6" />
              <path d={buildTrendPath('critical')} fill="none" stroke="#F43F5E" strokeWidth="1.6" />

              {alarmTrend.map((pt, i) => {
                const x =
                  alarmTrend.length > 1
                    ? padL + (i / (alarmTrend.length - 1)) * tInnerW
                    : padL;
                return (
                  <g key={pt.date}>
                    <text
                      x={x}
                      y={trendH - 4}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {pt.date}
                    </text>
                    <rect
                      x={x - 20}
                      y={padT}
                      width="40"
                      height={tInnerH}
                      fill="transparent"
                      onMouseEnter={() => setHoveredTrendIdx(i)}
                    />
                  </g>
                );
              })}
            </svg>

            {hoveredTrendIdx !== null && alarmTrend[hoveredTrendIdx] && (
              <div className="absolute top-0 right-2 rounded-lg bg-[#0A101F]/95 border border-slate-700/80 px-2.5 py-1.5 text-[11px] font-mono tabular-nums pointer-events-none shadow-lg">
                <div className="text-white font-semibold">{alarmTrend[hoveredTrendIdx].date}</div>
                <div className="text-rose-400">Critical: {alarmTrend[hoveredTrendIdx].critical}</div>
                <div className="text-fuchsia-300">Major: {alarmTrend[hoveredTrendIdx].major}</div>
                <div className="text-violet-300">Minor: {alarmTrend[hoveredTrendIdx].minor}</div>
                <div className="text-amber-300">Warning: {alarmTrend[hoveredTrendIdx].warning}</div>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Alarm Detail Modal */}
      {selectedAlarm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-[#0D1426] border border-slate-700/80 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-mono text-violet-300">
                  {selectedAlarm.level} · {selectedAlarm.deviceType}
                </span>
                <h3 className="text-sm font-semibold text-white mt-1">{selectedAlarm.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlarm(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-lg bg-[#0A101F] border border-slate-800 p-3 space-y-1.5 text-xs">
              <div className="text-slate-400">
                Source: <span className="font-mono text-slate-200">{selectedAlarm.source}</span>
              </div>
              <div className="text-slate-400">
                Timestamp:{' '}
                <span className="font-mono text-slate-200 tabular-nums">{selectedAlarm.time}</span>
              </div>
              <p className="text-slate-300 pt-1 leading-relaxed">{selectedAlarm.details}</p>
            </div>
            <div className="flex items-center justify-end gap-2">
              {!selectedAlarm.acknowledged && (
                <button
                  type="button"
                  onClick={() => {
                    onAcknowledgeAlarm(selectedAlarm.id);
                    setSelectedAlarm(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-indigo-100 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Acknowledge</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClearAlarm(selectedAlarm.id);
                  setSelectedAlarm(null);
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-rose-600/80 hover:bg-rose-500 text-white cursor-pointer"
              >
                Clear Alarm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Alarms Modal */}
      {showAllAlarmsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-4xl rounded-xl bg-[#0D1426] border border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h3 className="text-base font-semibold text-white">
                All OLT & ONU Alarms ({alarms.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowAllAlarmsModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 max-h-[70vh] overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-300">
                    <th className="py-2 pr-3">Level</th>
                    <th className="py-2 pr-3">Alarm Name</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {alarms.map((a) => (
                    <tr key={a.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 pr-3 font-medium text-violet-300">{a.level}</td>
                      <td className="py-2.5 pr-3 text-white">{a.name}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-300">{a.source}</td>
                      <td className="py-2.5 pr-3 font-mono text-slate-300 tabular-nums">{a.time}</td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        {!a.acknowledged && (
                          <button
                            type="button"
                            onClick={() => onAcknowledgeAlarm(a.id)}
                            className="text-emerald-300 hover:underline cursor-pointer"
                          >
                            Ack
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onClearAlarm(a.id)}
                          className="text-rose-300 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
