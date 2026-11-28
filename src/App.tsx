import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { AlertTriangle, CheckCircle2, Menu, X } from 'lucide-react';
import {
  INITIAL_ALARMS,
  INITIAL_ALARM_TREND,
  INITIAL_CUSTOMERS,
  INITIAL_DBA_PROFILES,
  INITIAL_DISCOVERED_ONUS,
  INITIAL_ONUS,
  INITIAL_PORTS,
  INITIAL_SYSLOGS,
  INITIAL_SYSTEM_INFO,
  INITIAL_TRAFFIC_SERIES,
  INITIAL_VLANS,
} from './data/initialOltState';
import {
  AlarmEntry,
  AutoSyncConfig,
  BillingPortalSummary,
  CustomerProfile,
  CustomerWebLink,
  DbaProfile,
  DiscoveredOnu,
  FiberCableCoreCount,
  FiberHealthAlert,
  FiberSplitterUnit,
  FieldHubState,
  FieldIssueType,
  FieldStaffMember,
  FieldWorkOrder,
  HardwareHealthSnapshot,
  NavTab,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  OnuStatus,
  PonBandwidthSample,
  PonThresholdConfig,
  PortStatus,
  SnmpScannerConfig,
  SnmpScannerStatus,
  SpeedTestResult,
  SyslogEntry,
  TrafficPoint,
  UserAccountProfile,
  VlanEntry,
  WarmRebootSchedule,
} from './types/olt';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, formatFirebaseAuthError } from './lib/firebase';
import { safeSyncData } from './utils/safeApiFetch';
import {
  clearPendingServerResync,
  executeChunkedRestoreStrategy,
  hasPendingServerResync,
  isInvalidOrPageNotFoundResponse,
} from './utils/storageIntegrityCheck';
import {
  loadWorkspaceSnapshotClientFromFirestore,
  saveFiberHealthAlertToFirestore,
  saveFieldWorkOrderToFirestore,
  saveSpeedTestResultToFirestore,
  saveWarmRebootScheduleToFirestore,
  saveWorkspaceChunksClientToFirestore,
  saveWorkspaceSnapshotClientToFirestore,
  signInFirebaseOperator,
  signOutFirebaseOperator,
  syncCustomersToFirestore,
  syncFieldStaffMemberToFirestore,
} from './lib/firebaseSyncService';
import { DEFAULT_WHATSAPP_GROUP_URL } from './utils/whatsappReport';
import { ErpOrbitalHub } from './components/ErpOrbitalHub';
import { ErpSidebar } from './components/ErpSidebar';
import {
  OfflineIndicator,
  PWAInstallHelperModal,
  SWUpdateToast,
} from './components/PWAInstallButton';
import { recordAppDiagnosticLog } from './utils/storageIntegrityCheck';
import { OltChassis } from './components/OltChassis';
import { OverviewView } from './components/OverviewView';
import type { OltBackupPayload } from './components/GoogleDriveBackupCard';
import { OltLoginScreen } from './components/OltLoginScreen';
import { DeploymentView } from './components/DeploymentView';
const BandwidthView = lazyWithRetry(() =>
  import('./components/BandwidthView').then((m) => ({ default: m.BandwidthView }))
);
const SfpTelemetryDashboardView = lazyWithRetry(() =>
  import('./components/SfpTelemetryDashboardView').then((m) => ({
    default: m.SfpTelemetryDashboardView,
  }))
);
const OnuView = lazyWithRetry(() =>
  import('./components/OnuView').then((m) => ({ default: m.OnuView }))
);
const ConfigurationView = lazyWithRetry(() =>
  import('./components/ConfigurationView').then((m) => ({ default: m.ConfigurationView }))
);
const StatisticsView = lazyWithRetry(() =>
  import('./components/StatisticsView').then((m) => ({ default: m.StatisticsView }))
);
const MaintenanceView = lazyWithRetry(() =>
  import('./components/MaintenanceView').then((m) => ({ default: m.MaintenanceView }))
);
const LiveOltPortalView = lazyWithRetry(() =>
  import('./components/LiveOltPortalView').then((m) => ({ default: m.LiveOltPortalView }))
);
const HomeSystemsView = lazyWithRetry(() =>
  import('./components/HomeSystemsView').then((m) => ({ default: m.HomeSystemsView }))
);
const CustomerManagementView = lazyWithRetry(() =>
  import('./components/CustomerManagementView').then((m) => ({ default: m.CustomerManagementView }))
);
const MacMatchingView = lazyWithRetry(() =>
  import('./components/MacMatchingView').then((m) => ({ default: m.MacMatchingView }))
);
const FieldStaffView = lazyWithRetry(() =>
  import('./components/FieldStaffView').then((m) => ({ default: m.FieldStaffView }))
);
const OpticalCableAuditorView = lazyWithRetry(() =>
  import('./components/OpticalCableAuditorView').then((m) => ({
    default: m.OpticalCableAuditorView,
  }))
);
const PortInspectorModal = lazyWithRetry(() =>
  import('./components/PortInspectorModal').then((m) => ({ default: m.PortInspectorModal }))
);
const PortInsightsModal = lazyWithRetry(() =>
  import('./components/PortInsightsModal').then((m) => ({ default: m.PortInsightsModal }))
);
const LinePowerFaultModal = lazyWithRetry(() =>
  import('./components/LinePowerFaultModal').then((m) => ({ default: m.LinePowerFaultModal }))
);
const CustomerWebLinksModal = lazyWithRetry(() =>
  import('./components/CustomerWebLinksModal').then((m) => ({ default: m.CustomerWebLinksModal }))
);
const UnifiedOltBillingSyncModal = lazyWithRetry(() =>
  import('./components/UnifiedOltBillingSyncModal').then((m) => ({
    default: m.UnifiedOltBillingSyncModal,
  }))
);
const PlayStoreAppModal = lazyWithRetry(() =>
  import('./components/PlayStoreAppModal').then((m) => ({
    default: m.PlayStoreAppModal,
  }))
);
const PersonalWorkDashboardView = lazyWithRetry(() =>
  import('./components/PersonalWorkDashboardView').then((m) => ({
    default: m.PersonalWorkDashboardView,
  }))
);
import {
  OPEN_STORE_LISTING_EVENT,
  clearStoreLandingRoute,
  isStoreLandingRoute,
} from './utils/appStoreLinks';
import {
  AppSessionRole,
  AppSessionState,
  getInitialSessionState,
  lockOltAppSession,
  markSessionUnlocked,
} from './utils/oltAuth';
import { getErpNavLabel } from './utils/navItems';
import { applyThemeToDocument, getInitialTheme, type AppTheme } from './utils/theme';
import {
  evaluatePonPort,
  getEffectivePonThreshold,
  loadPonThresholds,
  savePonThresholds,
} from './utils/ponThresholds';
import { parseOltBulkText } from './utils/oltBulkParser';
import { postJsonWithRetry } from './utils/safeApiFetch';
import { autoLinkCustomersWithOnus, parseBillingCustomersText } from './utils/billingBulkParser';
import {
  buildCustomerOnuIndex,
  reconcileCustomerOnuLinks,
} from './utils/customerOnuMatcher';
import {
  deriveSplittersFromOnus,
  parseSplitterCapacity,
} from './utils/splitterUtils';
import {
  DEFAULT_FIBER_CABLE_CORES,
  loadPonCableCoreCounts,
  saveAllPonCableCoreCounts,
  savePonCableCoreCount,
} from './utils/fiberCoreMap';
import {
  applyLifetimeSpeedPrefs,
  DEFAULT_NPERF_BD_URL,
  saveCustomerSpeedPref,
} from './utils/customerSpeedDiagnostics';
import { LocalDataHealthBanner } from './components/LocalDataHealthBanner';
import {
  recoverAndMergeLocalStorageData,
  runLocalStorageHealthCheck,
  safeNormalizeCustomersForRuntime,
  safeNormalizeOnusForRuntime,
  type LocalHealthCheckReport,
} from './utils/localStateHealthCheck';

const THIRTY_MIN_MS = 30 * 60 * 1000;

function isFiberSfpPort(p: OltPort): boolean {
  return (
    p.media === 'Fiber' ||
    p.group === 'PON' ||
    p.group === 'GE_SFP' ||
    p.group === 'XGE'
  );
}

function appendAndTrim30MinHistory(
  prev: PonBandwidthSample[],
  nextPt: PonBandwidthSample
): PonBandwidthSample[] {
  const cutoff = (nextPt.timestampMs ?? Date.now()) - THIRTY_MIN_MS;
  const filtered = prev.filter((item) => (item.timestampMs ?? cutoff) >= cutoff);
  return [...filtered.slice(-539), nextPt];
}

function buildPonSample(
  portsList: OltPort[],
  onusList: OnuDevice[],
  timeLabel?: string,
  perPonFactor?: Record<string, number>,
  timestampMs?: number,
  perSfpDelta?: Record<string, { txDelta?: number; rxDelta?: number; tempDelta?: number }>
): PonBandwidthSample {
  const tsMs = timestampMs ?? Date.now();
  const now = new Date(tsMs);
  const time =
    timeLabel ||
    `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(
      now.getSeconds()
    ).padStart(2, '0')}`;
  const perPon: PonBandwidthSample['perPon'] = {};
  const perSfp: NonNullable<PonBandwidthSample['perSfp']> = {};

  for (const p of portsList) {
    if (p.group === 'PON') {
      const pOnus = onusList.filter(
        (o) => o.ponPortId === p.id && o.status === 'Online' && o.active
      );
      const onuDown = pOnus.reduce((s, o) => s + (o.rxMbps || 0), 0);
      const onuUp = pOnus.reduce((s, o) => s + (o.txMbps || 0), 0);
      const baseDown = p.status === 'Up' ? (p.txMbps > 0 ? p.txMbps : onuDown) : 0;
      const baseUp = p.status === 'Up' ? (p.rxMbps > 0 ? p.rxMbps : onuUp) : 0;
      const factor = perPonFactor?.[p.id] ?? 1;
      const downMbps = Number((baseDown * factor).toFixed(1));
      const upMbps = Number((baseUp * factor).toFixed(1));
      perPon[p.id] = {
        downMbps,
        upMbps,
        totalMbps: Number((downMbps + upMbps).toFixed(1)),
      };
    }

    if (isFiberSfpPort(p)) {
      const ponMetrics = perPon[p.id];
      const factor = perPonFactor?.[p.id] ?? 1;
      // On PON ports, txMbps = Download (OLT -> ONU) and rxMbps = Upload (ONU -> OLT).
      // On Uplink ports (GE_SFP / XGE), rxMbps = Download (Core -> OLT) and txMbps = Upload (OLT -> Core).
      const sfpDown = ponMetrics
        ? ponMetrics.downMbps
        : p.status === 'Up'
        ? Number((Math.max(0, p.rxMbps) * factor).toFixed(1))
        : 0;
      const sfpUp = ponMetrics
        ? ponMetrics.upMbps
        : p.status === 'Up'
        ? Number((Math.max(0, p.txMbps) * factor).toFixed(1))
        : 0;
      const delta = perSfpDelta?.[p.id];
      const txPowerDbm =
        p.txPowerDbm !== null && Number.isFinite(p.txPowerDbm)
          ? Number((p.txPowerDbm + (p.status === 'Up' ? delta?.txDelta ?? 0 : 0)).toFixed(2))
          : null;
      const rxPowerDbm =
        p.rxPowerDbm !== null && Number.isFinite(p.rxPowerDbm)
          ? Number((p.rxPowerDbm + (p.status === 'Up' ? delta?.rxDelta ?? 0 : 0)).toFixed(2))
          : null;
      const temperatureC =
        p.temperatureC !== null && Number.isFinite(p.temperatureC)
          ? Number(
              Math.max(15, Math.min(85, p.temperatureC + (delta?.tempDelta ?? 0))).toFixed(1)
            )
          : null;
      perSfp[p.id] = {
        txPowerDbm,
        rxPowerDbm,
        temperatureC,
        downMbps: sfpDown,
        upMbps: sfpUp,
        totalMbps: Number((sfpDown + sfpUp).toFixed(1)),
      };
    }
  }
  return { time, timestampMs: tsMs, perPon, perSfp };
}

function buildInitialPonHistory(
  portsList: OltPort[],
  onusList: OnuDevice[]
): PonBandwidthSample[] {
  const samples: PonBandwidthSample[] = [];
  const nowMs = Date.now();
  const totalPoints = 60; // 60 points × 30s = 30-minute rolling baseline
  for (let i = totalPoints - 1; i >= 0; i--) {
    const tsMs = nowMs - i * 30_000;
    const dt = new Date(tsMs);
    const time = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(
      2,
      '0'
    )}:${String(dt.getSeconds()).padStart(2, '0')}`;
    const step = totalPoints - 1 - i;
    const wave = 0.88 + 0.22 * Math.sin(step * 0.45);
    const perPonFactor: Record<string, number> = {
      PON1: wave,
      PON2: 0.92 + 0.16 * Math.cos(step * 0.4),
      PON3: 0.9 + 0.18 * Math.sin(step * 0.55 + 1),
      PON4: 0.86 + 0.2 * Math.cos(step * 0.5 + 2),
    };
    const perSfpDelta: Record<string, { txDelta?: number; rxDelta?: number; tempDelta?: number }> = {};
    portsList.forEach((p, idx) => {
      if (!isFiberSfpPort(p)) return;
      const phase = step * 0.35 + idx * 0.8;
      if (perPonFactor[p.id] === undefined) {
        perPonFactor[p.id] = 0.9 + 0.16 * Math.sin(step * 0.42 + idx * 0.7);
      }
      perSfpDelta[p.id] = {
        txDelta: Number((Math.sin(phase) * 0.08).toFixed(2)),
        rxDelta: Number((Math.cos(phase * 0.9) * 0.18).toFixed(2)),
        tempDelta: Number((Math.sin(phase * 0.5) * 0.9 + (step / totalPoints - 0.5) * 0.4).toFixed(1)),
      };
    });
    samples.push(buildPonSample(portsList, onusList, time, perPonFactor, tsMs, perSfpDelta));
  }
  return samples;
}

export default function App() {
  const [authSession, setAuthSession] = useState<AppSessionState>(() =>
    getInitialSessionState()
  );
  const [deepLinkSpeedCustomerCode, setDeepLinkSpeedCustomerCode] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search).get('speedtest');
      return sp && sp.trim() ? sp.trim() : null;
    } catch {
      return null;
    }
  });
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sp = params.get('speedtest');
      if (sp && sp.trim()) return 'customers';
      const initialAuth = getInitialSessionState();
      if (initialAuth.unlocked && initialAuth.role === 'staff') return 'field-staff';
      const savedTab = localStorage.getItem('olt_active_tab_v1') as NavTab | null;
      const validTabs: NavTab[] = [
        'my-dashboard',
        'overview',
        'bandwidth',
        'sfp-telemetry',
        'customers',
        'field-staff',
        'mac-matching',
        'home-systems',
        'deployment',
        'cable-auditor',
        'onu',
        'configuration',
        'statistics',
        'maintenance',
        'live-olt',
      ];
      if (savedTab && validTabs.includes(savedTab)) return savedTab;
      if (initialAuth.unlocked && initialAuth.role === 'member') return 'my-dashboard';
    } catch {
      // ignore
    }
    return 'overview';
  });
  const [showErpHub, setShowErpHub] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [fieldHubState, setFieldHubState] = useState<FieldHubState>({
    teamInviteCode: 'DIP-4829',
    staff: [],
    tasks: [],
  });
  const [fieldSseConnected, setFieldSseConnected] = useState(false);
  const [lang, setLang] = useState<'en' | 'bn'>('en');
  const [theme, setTheme] = useState<AppTheme>(() => getInitialTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);
  const [livePolling, setLivePolling] = useState<boolean>(true);
  const [unsavedChanges, setUnsavedChanges] = useState<boolean>(false);
  const [oltPortalUrl, setOltPortalUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('olt_portal_url') || 'http://103.158.206.4:6560/cgi/login.php';
    } catch {
      return 'http://103.158.206.4:6560/cgi/login.php';
    }
  });

  const [datasetState, setDatasetState] = useState<'demo' | 'custom' | 'cleared'>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared' || flag === 'custom') return flag;
      if (localStorage.getItem('olt_custom_onus_v1')) return 'custom';
    } catch {
      // ignore
    }
    return 'demo';
  });

  const [systemInfo, setSystemInfo] = useState<OltSystemInfo>(() => {
    try {
      if (localStorage.getItem('olt_clean_slate_v1') === 'cleared') {
        return {
          ...INITIAL_SYSTEM_INFO,
          cpuPercent: 0,
          memoryPercent: 0,
          memoryFreeMb: INITIAL_SYSTEM_INFO.memoryTotalMb,
          temperatureC: 0,
        };
      }
    } catch {
      // ignore
    }
    return INITIAL_SYSTEM_INFO;
  });
  const [ports, setPorts] = useState<OltPort[]>(() => {
    let savedCores: Record<string, FiberCableCoreCount> = {};
    try {
      savedCores = loadPonCableCoreCounts();
      if (localStorage.getItem('olt_clean_slate_v1') === 'cleared') {
        return INITIAL_PORTS.map((p) => ({
          ...p,
          cableCoreCount:
            p.group === 'PON' ? savedCores[p.id] ?? p.cableCoreCount ?? DEFAULT_FIBER_CABLE_CORES : p.cableCoreCount,
          rxMbps: 0,
          txMbps: 0,
          packetsRx: 0,
          packetsTx: 0,
          crcErrors: 0,
          dropErrors: 0,
        }));
      }
    } catch {
      // ignore
    }
    return INITIAL_PORTS.map((p) =>
      p.group === 'PON'
        ? { ...p, cableCoreCount: savedCores[p.id] ?? p.cableCoreCount ?? DEFAULT_FIBER_CABLE_CORES }
        : p
    );
  });
  const [onus, setOnus] = useState<OnuDevice[]>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared') return [];
      const saved = localStorage.getItem('olt_custom_onus_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (Array.isArray(parsed)) return safeNormalizeOnusForRuntime(parsed);
      }
    } catch {
      // ignore storage errors; on-mount Health Check will detect and offer recovery
    }
    return INITIAL_ONUS;
  });
  const [fiberSplitters, setFiberSplitters] = useState<FiberSplitterUnit[]>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared') return [];
      const saved = localStorage.getItem('olt_fiber_splitters_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is FiberSplitterUnit =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as FiberSplitterUnit).id === 'string' &&
                  typeof (item as FiberSplitterUnit).ponPortId === 'string'
              )
          );
        }
      }
    } catch {
      // ignore
    }
    return deriveSplittersFromOnus(onus, ports, []);
  });
  const [discoveredOnus, setDiscoveredOnus] = useState<DiscoveredOnu[]>(() => {
    try {
      const savedPending = localStorage.getItem('olt_pending_auth_onus_v1');
      if (savedPending) {
        const parsed = JSON.parse(savedPending) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is DiscoveredOnu =>
              Boolean(item && typeof item === 'object' && typeof (item as DiscoveredOnu).mac === 'string')
          );
        }
      }
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared' || flag === 'custom') return [];
    } catch {
      // ignore
    }
    return INITIAL_DISCOVERED_ONUS;
  });
  const [snmpScannerConfig, setSnmpScannerConfig] = useState<SnmpScannerConfig>(() => {
    const defaults: SnmpScannerConfig = {
      enabled: false,
      oltIp: '103.148.72.28',
      snmpPort: 161,
      hasCommunityConfigured: true,
      intervalSec: 60,
      oids: {
        onuMac: '1.3.6.1.4.1.25355.3.2.6.3.2.1.11',
        onuStatus: '1.3.6.1.4.1.25355.3.2.6.3.2.1.39',
        onuRxPower: '1.3.6.1.4.1.25355.3.2.6.14.2.1.8',
        unauthMac: '',
      },
    };
    try {
      const raw = localStorage.getItem('olt_snmp_scanner_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SnmpScannerConfig>;
        if (parsed && typeof parsed === 'object') {
          return {
            ...defaults,
            ...parsed,
            snmpCommunity: undefined,
            oids: {
              ...defaults.oids,
              ...(parsed.oids || {}),
            },
          };
        }
      }
    } catch {
      // ignore
    }
    return defaults;
  });
  const [snmpScannerStatus, setSnmpScannerStatus] = useState<SnmpScannerStatus | null>(null);
  const [snmpScanning, setSnmpScanning] = useState(false);
  const [alarms, setAlarms] = useState<AlarmEntry[]>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared' || flag === 'custom') return [];
    } catch {
      // ignore
    }
    return INITIAL_ALARMS;
  });
  const [trafficSeries, setTrafficSeries] = useState<TrafficPoint[]>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared' || flag === 'custom') {
        return INITIAL_TRAFFIC_SERIES.map((pt) => ({ ...pt, txMbps: 0, rxMbps: 0 }));
      }
    } catch {
      // ignore
    }
    return INITIAL_TRAFFIC_SERIES;
  });
  const [alarmTrend] = useState(INITIAL_ALARM_TREND);
  const [vlans, setVlans] = useState<VlanEntry[]>(() => {
    try {
      const saved = localStorage.getItem('olt_vlans_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as VlanEntry[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return INITIAL_VLANS;
  });
  const [dbaProfiles, setDbaProfiles] = useState<DbaProfile[]>(() => {
    try {
      const saved = localStorage.getItem('olt_dba_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as DbaProfile[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return INITIAL_DBA_PROFILES;
  });
  const [syslogs, setSyslogs] = useState<SyslogEntry[]>(INITIAL_SYSLOGS);
  const [hardwareSnapshots, setHardwareSnapshots] = useState<HardwareHealthSnapshot[]>(() => {
    try {
      const saved = localStorage.getItem('olt_hardware_snapshots_v1');
      return saved ? (JSON.parse(saved) as HardwareHealthSnapshot[]) : [];
    } catch {
      return [];
    }
  });
  const [customers, setCustomers] = useState<CustomerProfile[]>(() => {
    try {
      const flag = localStorage.getItem('olt_clean_slate_v1');
      if (flag === 'cleared') return [];
      const saved = localStorage.getItem('olt_customers_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (Array.isArray(parsed)) return safeNormalizeCustomersForRuntime(parsed);
      }
    } catch {
      // ignore storage errors; on-mount Health Check will detect and offer recovery
    }
    return applyLifetimeSpeedPrefs(INITIAL_CUSTOMERS);
  });
  const [billingSummary, setBillingSummary] = useState<BillingPortalSummary | null>(() => {
    try {
      if (localStorage.getItem('olt_clean_slate_v1') === 'cleared') return null;
      const saved = localStorage.getItem('olt_billing_summary_v1');
      if (saved) return JSON.parse(saved) as BillingPortalSummary;
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [primaryCustomerUrl, setPrimaryCustomerUrl] = useState<string>(() => {
    try {
      return (
        localStorage.getItem('olt_primary_customer_url_v1') ||
        'https://admin.bhola.net/index3.jsp'
      );
    } catch {
      return 'https://admin.bhola.net/index3.jsp';
    }
  });
  const [customerLinks, setCustomerLinks] = useState<CustomerWebLink[]>(() => {
    const defaults: CustomerWebLink[] = [
      {
        id: 'cwl-bhola-admin',
        label: 'Bhola.net Customers Web Portal',
        url: 'https://admin.bhola.net/index3.jsp',
        category: 'Customer Portal',
        note: 'Primary ISP Customer Admin & Billing Login',
      },
      {
        id: 'cwl-bhola-cid-320224',
        label: 'Customer Details (CID 320224)',
        url: 'https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=320224#',
        category: 'Customer Portal',
        note: 'Direct Bhola.net icustomerdetails link',
      },
      {
        id: 'cwl-whatsapp-fault-group',
        label: 'WhatsApp Fault Support Group',
        url: DEFAULT_WHATSAPP_GROUP_URL,
        category: 'Support',
        note: 'সমস্যা বিস্তারিত পাঠানোর অফিসিয়াল WhatsApp Group',
      },
      {
        id: 'cwl-nperf-bd-speed',
        label: 'nPerf BD Speed Test (Dhaka Radiant)',
        url: DEFAULT_NPERF_BD_URL,
        category: 'Support',
        note: 'Lifetime Auto System Speed Test — [BD] Dhaka - 100 Gb/s - Radiant',
      },
    ];
    try {
      const saved = localStorage.getItem('olt_customer_web_links_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as CustomerWebLink[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          let nextLinks = parsed;
          if (!nextLinks.some((l) => l.url.includes('chat.whatsapp.com'))) {
            nextLinks = [...nextLinks, defaults[2]];
          }
          if (!nextLinks.some((l) => l.url.includes('nperf.com'))) {
            nextLinks = [...nextLinks, defaults[3]];
          }
          return nextLinks;
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaults;
  });

  // Automated PON Warm Reboot Schedules, Fiber Health Alerts & Firebase Operator state
  const [warmRebootSchedules, setWarmRebootSchedules] = useState<WarmRebootSchedule[]>(() => {
    try {
      const raw = localStorage.getItem('olt_warm_reboot_schedules_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as WarmRebootSchedule[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [fiberHealthAlerts, setFiberHealthAlerts] = useState<FiberHealthAlert[]>(() => {
    try {
      const raw = localStorage.getItem('olt_fiber_health_alerts_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as FiberHealthAlert[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);
  const rxHistoryRef = useRef<
    Record<string, Array<{ ts: number; rx: number | null; status: OnuDevice['status'] }>>
  >({});

  // Chassis selection & legend filter
  const [selectedPortId, setSelectedPortId] = useState<string | null>(null);
  const [portInsightsPortId, setPortInsightsPortId] = useState<string | null>(null);
  const [highlightedStatus, setHighlightedStatus] = useState<PortStatus | null>(null);

  // Cross-tab deep linking state
  const [onuFilter, setOnuFilter] = useState<OnuStatus | 'All' | 'Alarm'>('All');
  const [onuPonFilter, setOnuPonFilter] = useState<string>('All');
  const [pendingInspectOnuId, setPendingInspectOnuId] = useState<string | null>(null);
  const [deploymentSubTab, setDeploymentSubTab] = useState<
    'topology' | 'discovery' | 'splitters' | 'splitter-management' | 'audit' | 'cable-routes' | 'map'
  >('topology');
  const [auditOnuId, setAuditOnuId] = useState<string | null>(null);
  const [cableAuditorOnuId, setCableAuditorOnuId] = useState<string | null>(null);

  // Toast, Line Inspector, Sync & Reboot modal
  const [toast, setToast] = useState<string | null>(null);
  const [inspectedLineOnu, setInspectedLineOnu] = useState<OnuDevice | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [webLinksModalOpen, setWebLinksModalOpen] = useState(false);
  const [storeLandingActive, setStoreLandingActive] = useState<boolean>(() => isStoreLandingRoute());
  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [rebootModalOpen, setRebootModalOpen] = useState(false);
  const [rebootingProgress, setRebootingProgress] = useState<number | null>(null);

  useEffect(() => {
    const onOpenStore = () => setStoreModalOpen(true);
    window.addEventListener(OPEN_STORE_LISTING_EVENT, onOpenStore);
    return () => window.removeEventListener(OPEN_STORE_LISTING_EVENT, onOpenStore);
  }, []);

  // PON custom thresholds & PON-by-PON bandwidth time series
  const [ponThresholds, setPonThresholds] = useState<PonThresholdConfig>(() => loadPonThresholds());
  const [ponTrafficHistory, setPonTrafficHistory] = useState<PonBandwidthSample[]>(() =>
    buildInitialPonHistory(ports, onus)
  );

  // Guarded OLT + Billing Permanent Fixed & Auto-Sync configuration (1m default)
  const [autoSyncConfig, setAutoSyncConfig] = useState<AutoSyncConfig>(() => {
    const fallback: AutoSyncConfig = {
      enabled: false,
      fixedPermanent: false,
      intervalSec: 60,
      oltUrl: 'http://103.158.206.4:6560/cgi/login.php',
      oltUsername: '',
      oltPassword: '',
      secondaryOltUrl: 'http://103.148.72.28/cgi/login.php',
      secondaryOltUsername: '',
      secondaryOltPassword: '',
      billingUrl: 'https://admin.bhola.net/index3.jsp',
      billingUsername: '',
      billingPassword: '',
    };
    try {
      const raw = localStorage.getItem('olt_auto_sync_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AutoSyncConfig>;
        return {
          ...fallback,
          enabled: Boolean(parsed.enabled),
          fixedPermanent: Boolean(parsed.fixedPermanent),
          intervalSec:
            typeof parsed.intervalSec === 'number' && parsed.intervalSec >= 15
              ? parsed.intervalSec
              : 60,
          oltUrl: parsed.oltUrl || fallback.oltUrl,
          oltUsername: parsed.oltUsername || '',
          oltPassword: parsed.oltPassword || '',
          secondaryOltUrl:
            parsed.secondaryOltUrl !== undefined
              ? parsed.secondaryOltUrl
              : fallback.secondaryOltUrl,
          secondaryOltUsername: parsed.secondaryOltUsername || '',
          secondaryOltPassword: parsed.secondaryOltPassword || '',
          billingUrl:
            parsed.billingUrl && !/admin\.bhola\.net\/main\/?$/i.test(parsed.billingUrl)
              ? parsed.billingUrl
              : fallback.billingUrl,
          billingUsername: parsed.billingUsername || '',
          billingPassword: parsed.billingPassword || '',
          lastSyncedAt: parsed.lastSyncedAt,
          lastError: parsed.lastError,
          lastOltStatus: parsed.lastOltStatus,
          lastSecondaryOltStatus: parsed.lastSecondaryOltStatus,
          lastBillingStatus: parsed.lastBillingStatus,
          lastOltMessage: parsed.lastOltMessage,
          lastSecondaryOltMessage: parsed.lastSecondaryOltMessage,
          lastBillingMessage: parsed.lastBillingMessage,
        };
      }
    } catch {
      // ignore storage errors
    }
    return fallback;
  });
  const [autoSyncing, setAutoSyncing] = useState(false);
  const autoSyncInFlightRef = useRef(false);
  const skipWorkspacePersistRef = useRef(false);
  const [manualSyncTick, setManualSyncTick] = useState(0);

  // Case A Google Maps Demo Key quota exceeded banner state
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Automated on-mount localStorage schema Health Check state
  const [healthCheckReport, setHealthCheckReport] = useState<LocalHealthCheckReport | null>(null);
  const [healthPromptDismissed, setHealthPromptDismissed] = useState(false);
  const [recoveringLocalData, setRecoveringLocalData] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  useEffect(() => {
    const report = runLocalStorageHealthCheck();
    setHealthCheckReport(report);
    if (report.hasDiscrepancies) {
      setHealthPromptDismissed(false);
      recordAppDiagnosticLog({
        severity: 'WARNING',
        category: 'schema-repair',
        module: 'PWA/HEALTH',
        message: report.summary,
        details: {
          onuIssues: report.onuIssueCount,
          customerIssues: report.customerIssueCount,
          quarantined: report.quarantinedSourceCount,
          chunks: report.chunkSourceCount,
        },
      });
    }
  }, []);

  // Hydrate Permanent Fixed OLT & Billing profile AND instant zero-click cached billing snapshot on mount
  useEffect(() => {
    let cancelled = false;
    const syncAbortController = new AbortController();
    void safeSyncData(syncAbortController.signal);
    fetch('/api/portals/fixed', { signal: syncAbortController.signal })
      .then((r) => r.json())
      .then((data: { ok?: boolean; config?: Partial<AutoSyncConfig> & { billingSessionUrl?: string } }) => {
        if (cancelled || !data?.ok || !data.config) return;
        const srv = data.config;
        setAutoSyncConfig((prev) => {
          const validPrevBilling =
            prev.billingUrl && !/admin\.bhola\.net\/main\/?$/i.test(prev.billingUrl)
              ? prev.billingUrl
              : '';
          const validSrvBilling =
            srv.billingUrl && !/admin\.bhola\.net\/main\/?$/i.test(srv.billingUrl)
              ? srv.billingUrl
              : '';
          const srvPermanentEnabled = Boolean(srv.fixedPermanent && srv.enabled);
          const merged: AutoSyncConfig = {
            ...prev,
            enabled: srvPermanentEnabled ? true : prev.fixedPermanent ? prev.enabled : Boolean(srv.enabled || prev.enabled),
            fixedPermanent: Boolean(prev.fixedPermanent || srv.fixedPermanent),
            intervalSec: prev.intervalSec || srv.intervalSec || 60,
            oltUrl: prev.oltUrl || srv.oltUrl || 'http://103.158.206.4:6560/cgi/login.php',
            oltUsername: prev.oltUsername || srv.oltUsername || '',
            oltPassword: prev.oltPassword || srv.oltPassword || '',
            secondaryOltUrl:
              prev.secondaryOltUrl !== undefined
                ? prev.secondaryOltUrl
                : srv.secondaryOltUrl || 'http://103.148.72.28/cgi/login.php',
            secondaryOltUsername: prev.secondaryOltUsername || srv.secondaryOltUsername || '',
            secondaryOltPassword: prev.secondaryOltPassword || srv.secondaryOltPassword || '',
            billingUrl:
              srv.billingSessionUrl ||
              validPrevBilling ||
              validSrvBilling ||
              'https://admin.bhola.net/index3.jsp',
            billingUsername: prev.billingUsername || srv.billingUsername || '',
            billingPassword: prev.billingPassword || srv.billingPassword || '',
          };
          try {
            localStorage.setItem('olt_auto_sync_v1', JSON.stringify(merged));
          } catch {
            // ignore
          }
          return merged;
        });
        if (srv.oltUrl) {
          setOltPortalUrl((cur) => cur || srv.oltUrl!);
        }
        if (srv.billingSessionUrl || srv.billingUrl) {
          setPrimaryCustomerUrl((cur) =>
            srv.billingSessionUrl ||
            (cur && !/admin\.bhola\.net\/main\/?$/i.test(cur) ? cur : '') ||
            (srv.billingUrl && !/admin\.bhola\.net\/main\/?$/i.test(srv.billingUrl)
              ? srv.billingUrl
              : '') ||
            'https://admin.bhola.net/index3.jsp'
          );
        }
      })
      .catch(() => undefined);

    // Restore workspace state from /api/workspace/restore if browser storage was evicted or outdated
    const restoreWorkspaceFromServer = async (forceOverride = false) => {
      const localFlag = (() => {
        try {
          return localStorage.getItem('olt_clean_slate_v1');
        } catch {
          return null;
        }
      })();
      const localUpdatedRaw = (() => {
        try {
          return localStorage.getItem('olt_workspace_updated_at_v1');
        } catch {
          return null;
        }
      })();
      const localUpdatedMs = localUpdatedRaw
        ? Number(localUpdatedRaw) || Date.parse(localUpdatedRaw) || 0
        : 0;
      const hasCustomCoreKeys = (() => {
        try {
          return Boolean(
            localStorage.getItem('olt_custom_onus_v1') || localStorage.getItem('olt_customers_v1')
          );
        } catch {
          return false;
        }
      })();
      const forceResync = forceOverride || hasPendingServerResync();
      const storageEvicted =
        forceResync || !localFlag || (localFlag !== 'demo' && !hasCustomCoreKeys);

      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      if (cancelled) return;

      const applyChunkedRestoreFallback = async (reason: string): Promise<boolean> => {
        if (cancelled) return false;
        const chunked = await executeChunkedRestoreStrategy({
          triggerReason: reason,
          persistToLocalStorage: true,
        });
        if (cancelled || !chunked.hydrated) return false;
        skipWorkspacePersistRef.current = true;
        if (chunked.onus.length > 0) {
          setOnus(chunked.onus);
        }
        if (chunked.customers.length > 0) {
          setCustomers(applyLifetimeSpeedPrefs(chunked.customers));
        }
        setDatasetState('custom');
        setHealthCheckReport(runLocalStorageHealthCheck());
        setHealthPromptDismissed(true);
        return true;
      };

      const effectiveClientUpdatedAt = forceResync ? '0' : String(localUpdatedMs || '');
      fetch(
        `/api/workspace/restore?clientUpdatedAt=${encodeURIComponent(effectiveClientUpdatedAt)}${
          forceResync ? '&forceResync=1' : ''
        }`,
        {
          cache: 'no-store',
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
          signal: syncAbortController.signal,
        }
      )
        .then((r) => {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (!r.ok || isInvalidOrPageNotFoundResponse(r.status, ct)) return null;
          return r.json().catch(() => null);
        })
        .then(
          async (
            ws: {
              ok?: boolean;
              source?: string;
              evicted?: boolean;
              outdated?: boolean;
              shouldRestore?: boolean;
              updatedAt?: string;
              updatedAtMs?: number;
              snapshot?: {
                datasetState?: 'demo' | 'custom' | 'cleared';
                onus?: OnuDevice[];
                customers?: CustomerProfile[];
                fiberSplitters?: FiberSplitterUnit[];
                vlans?: VlanEntry[];
                dbaProfiles?: DbaProfile[];
                ponThresholds?: PonThresholdConfig;
                billingSummary?: BillingPortalSummary;
                discoveredOnus?: DiscoveredOnu[];
                activeTab?: NavTab;
                oltPortalUrl?: string;
                primaryCustomerUrl?: string;
                updatedAt?: string;
                updatedAtMs?: number;
              } | null;
            } | null
          ) => {
            if (cancelled) return;
            let effectiveWs = ws;
            if ((!effectiveWs?.ok || !effectiveWs?.snapshot) && auth.currentUser) {
              try {
                const clientSnap = await loadWorkspaceSnapshotClientFromFirestore();
                if (cancelled) return;
                if (clientSnap.snapshot) {
                  effectiveWs = {
                    ok: true,
                    source: 'firestore-client',
                    evicted: storageEvicted,
                    outdated: clientSnap.updatedAtMs > localUpdatedMs,
                    shouldRestore:
                      forceResync || storageEvicted || clientSnap.updatedAtMs > localUpdatedMs,
                    updatedAtMs: clientSnap.updatedAtMs,
                    snapshot: clientSnap.snapshot as NonNullable<typeof ws>['snapshot'],
                  };
                }
              } catch {
                // Ignore client Firestore fallback error if unverified or offline
              }
            }
            if (!effectiveWs || !effectiveWs.ok || !effectiveWs.snapshot) {
              const recoveredFromChunks = await applyChunkedRestoreFallback(
                effectiveWs ? 'app-workspace-snapshot-missing' : 'app-workspace-restore-http-error'
              );
              if (!recoveredFromChunks && forceResync && effectiveWs?.source === 'none') {
                clearPendingServerResync();
              }
              return;
            }
            const st = effectiveWs.snapshot;
            const serverMs =
              effectiveWs.updatedAtMs ||
              st.updatedAtMs ||
              (st.updatedAt ? Date.parse(st.updatedAt) : 0) ||
              0;
            const isOutdated = serverMs > localUpdatedMs;

            if (!forceResync && !storageEvicted && !isOutdated && !effectiveWs.shouldRestore) return;
            const hasRestorablePayload = Boolean(
              (st.datasetState && st.datasetState !== 'demo') ||
                (Array.isArray(st.onus) && st.onus.length > 0) ||
                (Array.isArray(st.customers) && st.customers.length > 0) ||
                st.ponThresholds ||
                st.billingSummary
            );
            if (!hasRestorablePayload) {
              const recoveredFromChunks = await applyChunkedRestoreFallback(
                'app-workspace-snapshot-empty-payload'
              );
              if (!recoveredFromChunks && forceResync) clearPendingServerResync();
              return;
            }

            skipWorkspacePersistRef.current = true;
            if (forceResync) clearPendingServerResync();

            if (Array.isArray(st.onus)) {
              setOnus(st.onus);
              try {
                localStorage.setItem('olt_custom_onus_v1', JSON.stringify(st.onus));
              } catch {
                // ignore
              }
            }
            if (Array.isArray(st.customers)) {
              const enhanced = applyLifetimeSpeedPrefs(st.customers);
              setCustomers(enhanced);
              try {
                localStorage.setItem('olt_customers_v1', JSON.stringify(enhanced));
              } catch {
                // ignore
              }
            }
            if (Array.isArray(st.fiberSplitters)) {
              setFiberSplitters(st.fiberSplitters);
              try {
                localStorage.setItem('olt_fiber_splitters_v1', JSON.stringify(st.fiberSplitters));
              } catch {
                // ignore
              }
            }
            if (Array.isArray(st.vlans) && st.vlans.length > 0) {
              setVlans(st.vlans);
              try {
                localStorage.setItem('olt_vlans_v1', JSON.stringify(st.vlans));
              } catch {
                // ignore
              }
            }
            if (Array.isArray(st.dbaProfiles) && st.dbaProfiles.length > 0) {
              setDbaProfiles(st.dbaProfiles);
              try {
                localStorage.setItem('olt_dba_v1', JSON.stringify(st.dbaProfiles));
              } catch {
                // ignore
              }
            }
            if (st.ponThresholds) {
              setPonThresholds(st.ponThresholds);
              savePonThresholds(st.ponThresholds);
            }
            if (st.billingSummary) {
              persistBillingSummary(st.billingSummary);
            }
            if (Array.isArray(st.discoveredOnus)) {
              const knownMacs = new Set(
                (Array.isArray(st.onus) ? st.onus : onus)
                  .map((o) => String(o.mac || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase())
                  .filter((h) => h.length === 12)
              );
              const filteredPending = st.discoveredOnus.filter((d) => {
                const hex = String(d.mac || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
                return hex.length === 12 && !knownMacs.has(hex);
              });
              setDiscoveredOnus(filteredPending);
              try {
                localStorage.setItem('olt_pending_auth_onus_v1', JSON.stringify(filteredPending));
              } catch {
                // ignore
              }
            }
            if (st.oltPortalUrl) setOltPortalUrl(st.oltPortalUrl);
            if (st.primaryCustomerUrl) {
              setPrimaryCustomerUrl(st.primaryCustomerUrl);
              try {
                localStorage.setItem('olt_primary_customer_url_v1', st.primaryCustomerUrl);
              } catch {
                // ignore
              }
            }
            if (st.activeTab) {
              setActiveTab(st.activeTab);
              try {
                localStorage.setItem('olt_active_tab_v1', st.activeTab);
              } catch {
                // ignore
              }
            }
            if (st.datasetState) {
              setDatasetState(st.datasetState);
              try {
                localStorage.setItem('olt_clean_slate_v1', st.datasetState);
              } catch {
                // ignore
              }
            }
            if (serverMs > 0) {
              try {
                localStorage.setItem('olt_workspace_updated_at_v1', String(serverMs));
              } catch {
                // ignore
              }
            }
          }
        )
        .catch(async (err: unknown) => {
          const recoveredFromChunks = await applyChunkedRestoreFallback(
            'app-workspace-restore-network-error'
          );
          if (recoveredFromChunks) return;
          if (typeof navigator === 'undefined' || navigator.onLine) {
            recordAppDiagnosticLog({
              severity: 'ERROR',
              category: 'sync-failure',
              module: 'PWA/SYNC',
              message: `Workspace restore request failed: ${
                err instanceof Error ? err.message : 'Network error'
              }`,
              details: { forceOverride },
            });
          }
        });
    };

    void restoreWorkspaceFromServer();
    const handleServerAwake = () => {
      if (!cancelled) {
        void restoreWorkspaceFromServer();
      }
    };
    const handleRecoverConnection = () => {
      if (!cancelled) {
        void restoreWorkspaceFromServer(true);
      }
    };
    const handleChunkedRestoreApplied = () => {
      if (cancelled) return;
      try {
        const rawOnus = localStorage.getItem('olt_custom_onus_v1');
        if (rawOnus) {
          const parsedOnus = JSON.parse(rawOnus) as unknown;
          if (Array.isArray(parsedOnus) && parsedOnus.length > 0) {
            skipWorkspacePersistRef.current = true;
            setOnus(safeNormalizeOnusForRuntime(parsedOnus));
          }
        }
        const rawCusts = localStorage.getItem('olt_customers_v1');
        if (rawCusts) {
          const parsedCusts = JSON.parse(rawCusts) as unknown;
          if (Array.isArray(parsedCusts) && parsedCusts.length > 0) {
            skipWorkspacePersistRef.current = true;
            setCustomers(safeNormalizeCustomersForRuntime(parsedCusts));
          }
        }
        setDatasetState('custom');
        setHealthCheckReport(runLocalStorageHealthCheck());
      } catch {
        // Ignore storage parse error
      }
    };
    window.addEventListener('olt-server-awake', handleServerAwake);
    window.addEventListener('olt-recover-connection', handleRecoverConnection);
    window.addEventListener('olt-workspace-synced', handleRecoverConnection);
    window.addEventListener('olt-chunked-restore-applied', handleChunkedRestoreApplied);

    let lastRestoredUid: string | null = auth.currentUser?.uid ?? null;
    const unsubAuthRestore = onAuthStateChanged(auth, (fbUser) => {
      if (!cancelled && fbUser && fbUser.uid !== lastRestoredUid) {
        lastRestoredUid = fbUser.uid;
        void restoreWorkspaceFromServer();
      } else if (!fbUser) {
        lastRestoredUid = null;
      }
    });

    fetch('/api/billing/latest')
      .then((r) => r.json())
      .then(
        (latest: {
          ok?: boolean;
          rawText?: string;
          sessionUrl?: string;
          billingSummary?: BillingPortalSummary;
          syncedAt?: string;
        }) => {
          if (cancelled || !latest?.ok || !latest.rawText) return;
          const targetSessionUrl =
            latest.sessionUrl || latestSyncRefs.current.primaryCustomerUrl;
          const parsed = parseBillingCustomersText(latest.rawText, targetSessionUrl);
          if (parsed.rows.length > 0) {
            const linked = autoLinkCustomersWithOnus(
              parsed.rows,
              latestSyncRefs.current.onus,
              latestSyncRefs.current.customers
            );
            latestSyncRefs.current.applySync({
              customers: linked.customers,
              billingSummary: latest.billingSummary || null,
              mode: 'replace',
              silent: true,
            });
          } else if (latest.billingSummary) {
            persistBillingSummary(latest.billingSummary);
          }
          if (latest.sessionUrl) {
            setPrimaryCustomerUrl(latest.sessionUrl);
            try {
              localStorage.setItem('olt_primary_customer_url_v1', latest.sessionUrl);
            } catch {
              // ignore
            }
          }
        }
      )
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unsubAuthRestore();
      window.removeEventListener('olt-server-awake', handleServerAwake);
      window.removeEventListener('olt-recover-connection', handleRecoverConnection);
      window.removeEventListener('olt-workspace-synced', handleRecoverConnection);
      window.removeEventListener('olt-chunked-restore-applied', handleChunkedRestoreApplied);
      syncAbortController.abort();
    };
  }, []);

  // Real-time Server-Sent Events (SSE) subscription to Field Staff Hub
  useEffect(() => {
    let cancelled = false;
    fetch('/api/field/state')
      .then((r) => r.json())
      .then((data: { ok?: boolean; state?: FieldHubState }) => {
        if (!cancelled && data?.ok && data.state) {
          setFieldHubState(data.state);
        }
      })
      .catch(() => undefined);

    const qs =
      authSession.unlocked && authSession.staffId
        ? `?staffId=${encodeURIComponent(authSession.staffId)}`
        : '';
    const es = new EventSource(`/api/field/stream${qs}`);

    const handleSyncEvent = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as FieldHubState;
        if (parsed && Array.isArray(parsed.staff) && Array.isArray(parsed.tasks)) {
          setFieldHubState(parsed);
        }
      } catch {
        // ignore malformed frame
      }
    };

    es.onopen = () => {
      if (!cancelled) setFieldSseConnected(true);
    };
    es.onerror = () => {
      if (!cancelled) setFieldSseConnected(false);
    };

    const eventNames = [
      'field:sync',
      'staff:presence',
      'staff:joined',
      'staff:added',
      'staff:removed',
      'invite:updated',
      'task:created',
      'task:updated',
      'task:deleted',
    ];
    for (const evName of eventNames) {
      es.addEventListener(evName, handleSyncEvent as EventListener);
    }

    return () => {
      cancelled = true;
      for (const evName of eventNames) {
        es.removeEventListener(evName, handleSyncEvent as EventListener);
      }
      es.close();
      setFieldSseConnected(false);
    };
  }, [authSession.unlocked, authSession.staffId]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const handleRecoverLocalData = useCallback(() => {
    if (recoveringLocalData) return;
    setRecoveringLocalData(true);
    try {
      const recovery = recoverAndMergeLocalStorageData({
        fallbackOnus: INITIAL_ONUS,
        fallbackCustomers: applyLifetimeSpeedPrefs(INITIAL_CUSTOMERS),
      });
      if (recovery.salvagedOnuCount > 0 || localStorage.getItem('olt_custom_onus_v1') !== null) {
        setOnus(recovery.onus);
      }
      if (recovery.salvagedCustomerCount > 0 || localStorage.getItem('olt_customers_v1') !== null) {
        setCustomers(recovery.customers);
      }
      if (recovery.salvagedOnuCount > 0 || recovery.salvagedCustomerCount > 0) {
        setDatasetState('custom');
        setUnsavedChanges(true);
      }
      setHealthCheckReport(recovery.reportAfter);
      setHealthPromptDismissed(!recovery.reportAfter.hasDiscrepancies);
      notify(recovery.message);
    } finally {
      setRecoveringLocalData(false);
    }
  }, [recoveringLocalData, notify]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  // Sync PON port rates & traffic series from actual loaded ONUs when not in demo mode
  useEffect(() => {
    if (datasetState === 'demo') return;
    const ponStats = new Map<string, { rx: number; tx: number; online: number; total: number }>();
    let totalRx = 0;
    let totalTx = 0;
    for (const o of onus) {
      const cur = ponStats.get(o.ponPortId) || { rx: 0, tx: 0, online: 0, total: 0 };
      cur.total += 1;
      if (o.status === 'Online' && o.active) {
        cur.online += 1;
        cur.rx += o.rxMbps || 0;
        cur.tx += o.txMbps || 0;
        totalRx += o.rxMbps || 0;
        totalTx += o.txMbps || 0;
      }
      ponStats.set(o.ponPortId, cur);
    }

    setPorts((prev) => {
      const activeFiberUplinks = prev.filter(
        (p) => (p.group === 'GE_SFP' || p.group === 'XGE') && p.status === 'Up'
      );
      const activeCopperUplinks =
        activeFiberUplinks.length === 0
          ? prev.filter((p) => p.group === 'GE_COPPER' && p.status === 'Up')
          : [];
      const activeUplinkIds = new Set(
        (activeFiberUplinks.length > 0 ? activeFiberUplinks : activeCopperUplinks).map((p) => p.id)
      );
      const divisor = Math.max(1, activeUplinkIds.size);

      return prev.map((p) => {
        if (p.group !== 'PON') {
          if (onus.length === 0) {
            return { ...p, rxMbps: 0, txMbps: 0 };
          }
          if (activeUplinkIds.has(p.id)) {
            return {
              ...p,
              rxMbps: Number((totalRx / divisor).toFixed(1)),
              txMbps: Number((totalTx / divisor).toFixed(1)),
            };
          }
          return p;
        }
        const st = ponStats.get(p.id);
        return {
          ...p,
          rxMbps: st ? Number(st.tx.toFixed(1)) : 0,
          txMbps: st ? Number(st.rx.toFixed(1)) : 0,
        };
      });
    });

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    setTrafficSeries((prev) =>
      onus.length === 0
        ? prev.map((pt) => ({ ...pt, rxMbps: 0, txMbps: 0 }))
        : [
            ...prev.slice(1),
            {
              time: `${hh}:${mm}:${ss}`,
              rxMbps: Number(totalRx.toFixed(1)),
              txMbps: Number(totalTx.toFixed(1)),
            },
          ]
    );
    setPonTrafficHistory((prev) => {
      const nextPt = buildPonSample(ports, onus, `${hh}:${mm}:${ss}`, undefined, now.getTime());
      return appendAndTrim30MinHistory(prev, nextPt);
    });
  }, [onus, datasetState]);

  // Live telemetry polling: only simulate fake jitter in demo mode; otherwise reflect real ONUs
  useEffect(() => {
    if (!livePolling) return;
    const interval = setInterval(() => {
      const now = new Date();
      const tsMs = now.getTime();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      const tsLabel = `${hh}:${mm}:${ss}`;

      if (datasetState === 'demo') {
        setSystemInfo((prev) => ({
          ...prev,
          uptimeSeconds: prev.uptimeSeconds + 3,
          cpuPercent: Math.max(7, Math.min(14, prev.cpuPercent + (Math.random() > 0.5 ? 1 : -1))),
          temperatureC: Number(
            Math.max(43.2, Math.min(44.8, prev.temperatureC + (Math.random() - 0.5) * 0.2)).toFixed(1)
          ),
        }));

        setTrafficSeries((prev) => {
          const last = prev[prev.length - 1] || { txMbps: 58.0, rxMbps: 185.0 };
          const nextRx = Number(
            Math.max(95, Math.min(365, last.rxMbps * 0.72 + (110 + Math.random() * 140) * 0.28)).toFixed(1)
          );
          const nextTx = Number(
            Math.max(28, Math.min(120, nextRx * 0.32 + (Math.random() - 0.5) * 8)).toFixed(1)
          );
          return [...prev.slice(1), { time: tsLabel, txMbps: nextTx, rxMbps: nextRx }];
        });

        setPonTrafficHistory((prev) => {
          const factors: Record<string, number> = {};
          const sfpDelta: Record<string, { txDelta?: number; rxDelta?: number; tempDelta?: number }> = {};
          for (const p of ports) {
            if (!isFiberSfpPort(p)) continue;
            factors[p.id] = 0.88 + Math.random() * 0.26;
            sfpDelta[p.id] = {
              txDelta: Number(((Math.random() - 0.5) * 0.14).toFixed(2)),
              rxDelta: Number(((Math.random() - 0.5) * 0.3).toFixed(2)),
              tempDelta: Number(((Math.random() - 0.5) * 1.4).toFixed(1)),
            };
          }
          const nextPt = buildPonSample(ports, onus, tsLabel, factors, tsMs, sfpDelta);
          return appendAndTrim30MinHistory(prev, nextPt);
        });
      } else {
        const baseRx = onus.reduce(
          (sum, o) => sum + (o.status === 'Online' && o.active ? o.rxMbps : 0),
          0
        );
        const baseTx = onus.reduce(
          (sum, o) => sum + (o.status === 'Online' && o.active ? o.txMbps : 0),
          0
        );
        setTrafficSeries((prev) => [
          ...prev.slice(1),
          {
            time: tsLabel,
            rxMbps: Number(baseRx.toFixed(1)),
            txMbps: Number(baseTx.toFixed(1)),
          },
        ]);
        setPonTrafficHistory((prev) => {
          const nextPt = buildPonSample(ports, onus, tsLabel, undefined, tsMs);
          return appendAndTrim30MinHistory(prev, nextPt);
        });
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [livePolling, datasetState, onus, ports]);

  const appendSyslog = useCallback(
    (severity: SyslogEntry['severity'], module: string, message: string) => {
      const now = new Date();
      const ts = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;
      setSyslogs((prev) => [
        { id: `log-${Date.now()}`, timestamp: ts, severity, module, message },
        ...prev.slice(0, 49),
      ]);
    },
    []
  );

  const handleSaveConfig = useCallback(() => {
    setUnsavedChanges(false);
    appendSyslog('INFO', 'CONFIG', 'Running configuration written to flash NVRAM.');
    notify(
      lang === 'en'
        ? 'Configuration saved to flash memory.'
        : 'কনফিগারেশন ফ্ল্যাশ মেমোরিতে সংরক্ষণ করা হয়েছে।'
    );
  }, [appendSyslog, notify, lang]);

  const handleUpdatePort = useCallback(
    (portId: string, patch: Partial<OltPort>) => {
      if (patch.cableCoreCount) {
        savePonCableCoreCount(portId, patch.cableCoreCount);
      }
      setPorts((prev) => prev.map((p) => (p.id === portId ? { ...p, ...patch } : p)));
      setUnsavedChanges(true);
      appendSyslog('NOTICE', 'PORT', `Updated interface ${portId} configuration.`);
      notify(`Port ${portId} settings applied.`);
    },
    [appendSyslog, notify]
  );

  const handleChangePonCableCores = useCallback(
    (ponPortId: string, cores: FiberCableCoreCount) => {
      savePonCableCoreCount(ponPortId, cores);
      setPorts((prev) =>
        prev.map((p) => (p.id === ponPortId ? { ...p, cableCoreCount: cores } : p))
      );
      setUnsavedChanges(true);
      notify(`${ponPortId} ক্যাবল ${cores} কোর হিসেবে সেট করা হয়েছে।`);
    },
    [notify]
  );

  const handleApplyAllPonCableCores = useCallback(
    (cores: FiberCableCoreCount) => {
      setPorts((prev) => {
        const ponIds = prev.filter((p) => p.group === 'PON').map((p) => p.id);
        saveAllPonCableCoreCounts(cores, ponIds);
        return prev.map((p) =>
          p.group === 'PON' ? { ...p, cableCoreCount: cores } : p
        );
      });
      setUnsavedChanges(true);
      notify(`সব PON পোর্টে ${cores} কোর ক্যাবল সেট করা হয়েছে।`);
    },
    [notify]
  );

  const persistOnus = useCallback((next: OnuDevice[]) => {
    setOnus(next);
    try {
      localStorage.setItem('olt_custom_onus_v1', JSON.stringify(next));
      if (next.length > 0) {
        localStorage.setItem('olt_clean_slate_v1', 'custom');
        setDatasetState('custom');
      }
    } catch {
      // ignore quota errors
    }
  }, []);

  const persistCustomers = useCallback((next: CustomerProfile[]) => {
    const withLifetimeSpeedLinks = applyLifetimeSpeedPrefs(next);
    setCustomers(withLifetimeSpeedLinks);
    try {
      localStorage.setItem('olt_customers_v1', JSON.stringify(withLifetimeSpeedLinks));
      if (withLifetimeSpeedLinks.length > 0) {
        localStorage.setItem('olt_clean_slate_v1', 'custom');
        setDatasetState('custom');
      }
    } catch {
      // ignore quota errors
    }
  }, []);

  const persistFiberSplitters = useCallback((next: FiberSplitterUnit[]) => {
    setFiberSplitters(next);
    try {
      localStorage.setItem('olt_fiber_splitters_v1', JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }, []);

  const persistBillingSummary = useCallback((next: BillingPortalSummary | null) => {
    setBillingSummary(next);
    try {
      if (next) {
        localStorage.setItem('olt_billing_summary_v1', JSON.stringify(next));
      } else {
        localStorage.removeItem('olt_billing_summary_v1');
      }
    } catch {
      // ignore quota errors
    }
  }, []);

  const persistDiscoveredOnus = useCallback((next: DiscoveredOnu[]) => {
    setDiscoveredOnus(next);
    try {
      localStorage.setItem('olt_pending_auth_onus_v1', JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }, []);

  const normalizeMacHex = (mac: string | undefined | null): string =>
    String(mac || '')
      .replace(/[^0-9A-Fa-f]/g, '')
      .toUpperCase();

  const latestOnusForScannerRef = useRef<OnuDevice[]>(onus);
  latestOnusForScannerRef.current = onus;
  const latestDiscoveredRef = useRef<DiscoveredOnu[]>(discoveredOnus);
  latestDiscoveredRef.current = discoveredOnus;
  const snmpScanInFlightRef = useRef(false);

  const reconcileAndApplySnmpResponse = useCallback(
    (
      payload: {
        status?: SnmpScannerStatus;
        pendingList?: DiscoveredOnu[];
        newlyAdded?: DiscoveredOnu[];
      },
      options?: { notifyNew?: boolean }
    ) => {
      if (payload.status) {
        setSnmpScannerStatus(payload.status);
        const nextCfg: SnmpScannerConfig = {
          enabled: payload.status.enabled,
          oltIp: payload.status.oltIp,
          snmpPort: payload.status.snmpPort,
          hasCommunityConfigured: payload.status.hasCommunityConfigured,
          intervalSec: payload.status.intervalSec,
          oids: payload.status.oids,
        };
        setSnmpScannerConfig(nextCfg);
        try {
          localStorage.setItem('olt_snmp_scanner_v1', JSON.stringify(nextCfg));
        } catch {
          // ignore
        }
      }

      if (Array.isArray(payload.pendingList)) {
        const knownHexSet = new Set(
          latestOnusForScannerRef.current
            .map((o) => normalizeMacHex(o.mac))
            .filter((h) => h.length === 12)
        );
        const existingHexSet = new Set(
          latestDiscoveredRef.current
            .map((d) => normalizeMacHex(d.mac))
            .filter((h) => h.length === 12)
        );

        const filteredPending = payload.pendingList.filter((d) => {
          const hex = normalizeMacHex(d.mac);
          return hex.length === 12 && !knownHexSet.has(hex);
        });

        // Preserve any local manual/demo entries not yet on server only if no server scan replaced them,
        // otherwise authoritative server SNMP list + non-duplicate local manual items
        const serverHexSet = new Set(filteredPending.map((d) => normalizeMacHex(d.mac)));
        const localOnlyManual = latestDiscoveredRef.current.filter((d) => {
          const hex = normalizeMacHex(d.mac);
          return (
            hex.length === 12 &&
            !knownHexSet.has(hex) &&
            !serverHexSet.has(hex) &&
            d.source === 'manual'
          );
        });

        const mergedPending = [...filteredPending, ...localOnlyManual];
        persistDiscoveredOnus(mergedPending);

        const brandNew = mergedPending.filter((d) => {
          const hex = normalizeMacHex(d.mac);
          return hex.length === 12 && !existingHexSet.has(hex);
        });

        if (options?.notifyNew && brandNew.length > 0) {
          appendSyslog(
            'NOTICE',
            'PON-SNMP',
            `SNMP scanner queued ${brandNew.length} new unregistered ONU MAC(s) to Pending Authorization (${brandNew
              .map((b) => b.mac)
              .slice(0, 3)
              .join(', ')}).`
          );
          notify(
            `Pending Authorization: ${brandNew.length} new ONU MAC(${brandNew[0].mac}) detected via SNMP.`
          );
        }
      }
    },
    [persistDiscoveredOnus, appendSyslog, notify]
  );

  // Hydrate SNMP Scanner status & pending list from backend on mount
  useEffect(() => {
    let cancelled = false;
    const knownMacsCsv = latestOnusForScannerRef.current
      .map((o) => o.mac)
      .filter(Boolean)
      .slice(0, 300)
      .join(',');
    fetch(`/api/olt/snmp-scanner/status?knownMacs=${encodeURIComponent(knownMacsCsv)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          res: {
            ok?: boolean;
            status?: SnmpScannerStatus;
            pendingList?: DiscoveredOnu[];
          } | null
        ) => {
          if (cancelled || !res?.ok) return;
          reconcileAndApplySnmpResponse(res, { notifyNew: false });
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reconcileAndApplySnmpResponse]);

  const handleUpdateSnmpScannerConfig = useCallback(
    async (patch: Partial<SnmpScannerConfig>, runImmediate = false) => {
      const merged: SnmpScannerConfig = {
        ...snmpScannerConfig,
        ...patch,
        oids: {
          ...snmpScannerConfig.oids,
          ...(patch.oids || {}),
        },
      };
      setSnmpScannerConfig(merged);
      try {
        localStorage.setItem(
          'olt_snmp_scanner_v1',
          JSON.stringify({ ...merged, snmpCommunity: undefined })
        );
      } catch {
        // ignore
      }

      if (runImmediate) setSnmpScanning(true);
      try {
        const resp = await fetch('/api/olt/snmp-scanner/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled: merged.enabled,
            oltIp: merged.oltIp,
            snmpPort: merged.snmpPort,
            ...(patch.snmpCommunity ? { snmpCommunity: patch.snmpCommunity } : {}),
            intervalSec: merged.intervalSec,
            oids: merged.oids,
            knownMacs: latestOnusForScannerRef.current.map((o) => o.mac).filter(Boolean),
            runImmediate,
          }),
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          status?: SnmpScannerStatus;
          pendingList?: DiscoveredOnu[];
          newlyAdded?: DiscoveredOnu[];
        } | null;
        if (!resp.ok || !data?.ok) {
          notify(data?.message || 'SNMP scanner config update failed.');
          return;
        }
        reconcileAndApplySnmpResponse(data, { notifyNew: runImmediate });
        notify(
          merged.enabled
            ? `Automated SNMP scanner enabled (every ${merged.intervalSec}s).`
            : 'SNMP scanner settings saved.'
        );
      } catch {
        notify('Unable to reach SNMP scanner backend.');
      } finally {
        if (runImmediate) setSnmpScanning(false);
      }
    },
    [snmpScannerConfig, reconcileAndApplySnmpResponse, notify]
  );

  const handleTriggerSnmpScan = useCallback(
    async (options?: { simulateTestOnu?: boolean; triggerSource?: 'auto' | 'manual' }) => {
      if (snmpScanInFlightRef.current) return;
      snmpScanInFlightRef.current = true;
      setSnmpScanning(true);
      try {
        const resp = await fetch('/api/olt/snmp-scanner/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            triggerSource: options?.triggerSource || 'manual',
            simulateTestOnu: options?.simulateTestOnu === true,
            knownMacs: latestOnusForScannerRef.current.map((o) => o.mac).filter(Boolean),
          }),
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          errorMessage?: string;
          status?: SnmpScannerStatus;
          pendingList?: DiscoveredOnu[];
          newlyAdded?: DiscoveredOnu[];
        } | null;
        if (!data) {
          notify('SNMP scanner request failed.');
          return;
        }
        reconcileAndApplySnmpResponse(data, { notifyNew: true });
        if (options?.triggerSource !== 'auto') {
          if (data.errorMessage) {
            notify(`SNMP poll unreachable: ${data.errorMessage}`);
          } else if (Array.isArray(data.newlyAdded) && data.newlyAdded.length === 0) {
            notify(
              `SNMP scan complete (${data.status?.totalPolledMacs ?? 0} MACs checked) — no new unregistered ONUs.`
            );
          }
        }
      } catch {
        if (options?.triggerSource !== 'auto') {
          notify('SNMP scanner network request failed.');
        }
      } finally {
        snmpScanInFlightRef.current = false;
        setSnmpScanning(false);
      }
    },
    [reconcileAndApplySnmpResponse, notify]
  );

  const handleDismissPendingOnu = useCallback(
    async (discId: string) => {
      const next = discoveredOnus.filter((d) => d.id !== discId);
      persistDiscoveredOnus(next);
      try {
        const resp = await fetch(`/api/olt/snmp-scanner/pending/${encodeURIComponent(discId)}`, {
          method: 'DELETE',
        });
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          status?: SnmpScannerStatus;
          pendingList?: DiscoveredOnu[];
        } | null;
        if (data?.ok) {
          reconcileAndApplySnmpResponse(data, { notifyNew: false });
        }
      } catch {
        // ignore network error; local list already updated
      }
      notify('Removed ONU from Pending Authorization list.');
    },
    [discoveredOnus, persistDiscoveredOnus, reconcileAndApplySnmpResponse, notify]
  );

  const handleClearDismissedPendingMacs = useCallback(async () => {
    try {
      const resp = await fetch('/api/olt/snmp-scanner/clear-dismissed', {
        method: 'POST',
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        status?: SnmpScannerStatus;
        pendingList?: DiscoveredOnu[];
      } | null;
      if (data?.ok) {
        reconcileAndApplySnmpResponse(data, { notifyNew: false });
      }
      notify('Dismissed MAC filter cleared. Next SNMP scan can re-detect dismissed ONUs.');
    } catch {
      notify('Could not clear dismissed MAC filter.');
    }
  }, [reconcileAndApplySnmpResponse, notify]);

  // Automated periodic SNMP scanner polling loop when enabled
  useEffect(() => {
    if (!snmpScannerConfig.enabled) return;
    const intervalMs = Math.max(15, snmpScannerConfig.intervalSec) * 1000;
    const timer = setInterval(() => {
      void handleTriggerSnmpScan({ triggerSource: 'auto' });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [snmpScannerConfig.enabled, snmpScannerConfig.intervalSec, handleTriggerSnmpScan]);

  const handleAuthorizeOnu = (
    discId: string,
    config: { name: string; location: string; vlanId: number; lineProfile: string }
  ) => {
    const disc = discoveredOnus.find((d) => d.id === discId);
    if (!disc) return;
    const nextIndex = Math.max(0, ...onus.map((o) => o.onuIndex)) + 1;
    const newOnu: OnuDevice = {
      id: `onu-${Date.now()}`,
      ponPortId: disc.ponPortId,
      onuIndex: nextIndex,
      name: config.name,
      model: disc.model,
      mac: disc.mac,
      sn: disc.sn,
      ip: `192.168.81.${140 + nextIndex}`,
      status: 'Online',
      active: true,
      hasAlarm: false,
      rxPowerDbm: disc.rxPowerDbm,
      txPowerDbm: 2.12,
      oltRxPowerDbm: Number((disc.rxPowerDbm - 1.5).toFixed(2)),
      distanceKm: disc.distanceKm,
      uptime: '0d 00h 01m',
      temperatureC: 42.4,
      vlanId: config.vlanId,
      lineProfile: config.lineProfile,
      downLimitMbps: 100,
      upLimitMbps: 50,
      rxMbps: 14.2,
      txMbps: 4.8,
      trafficActive: true,
      packetLossPct: 0,
      crcErrors: 0,
      splitterRatio: '1:8',
      tjCount: 2,
      lanPorts: [{ port: 1, link: 'Up', speed: '1000M' }],
      lastSeen: new Date().toISOString().slice(0, 19).replace('T', ' '),
      location: config.location,
      ...(disc.oltIp ? { oltHost: disc.oltIp } : {}),
    };
    persistOnus([newOnu, ...onus]);
    persistDiscoveredOnus(
      discoveredOnus.filter(
        (d) => d.id !== discId && normalizeMacHex(d.mac) !== normalizeMacHex(disc.mac)
      )
    );
    void fetch(`/api/olt/snmp-scanner/authorize/${encodeURIComponent(discId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mac: disc.mac }),
    }).catch(() => undefined);
    setUnsavedChanges(true);
    appendSyslog(
      'INFO',
      'PON-OAM',
      `Authorized ONU ${newOnu.name} (MAC: ${newOnu.mac}, SN: ${newOnu.sn}) on ${newOnu.ponPortId}.`
    );
    notify(`ONU ${newOnu.name} authorized and added to local OLT database.`);
  };

  const handleScanPonPorts = () => {
    void handleTriggerSnmpScan({ triggerSource: 'manual' });
  };

  const handleRebootOnu = useCallback(
    (onuId: string) => {
      const target = onus.find((o) => o.id === onuId);
      if (!target) return;
      appendSyslog('NOTICE', 'ONU-OAM', `Sent warm reboot command to ${target.name} (${target.sn}).`);
      notify(`Rebooting ONU ${target.name}...`);
    },
    [onus, appendSyslog, notify]
  );

  const handleDeleteOnu = useCallback(
    (onuId: string) => {
      const target = onus.find((o) => o.id === onuId);
      persistOnus(onus.filter((o) => o.id !== onuId));
      setUnsavedChanges(true);
      if (target) {
        appendSyslog('WARNING', 'ONU-OAM', `De-registered ONU ${target.name} from ${target.ponPortId}.`);
        notify(`ONU ${target.name} de-registered.`);
      }
    },
    [onus, persistOnus, appendSyslog, notify]
  );

  const handleUpdateOnu = useCallback(
    (onuId: string, patch: Partial<OnuDevice>) => {
      persistOnus(onus.map((o) => (o.id === onuId ? { ...o, ...patch } : o)));
      setUnsavedChanges(true);
      notify('ONU configuration updated.');
    },
    [onus, persistOnus, notify]
  );

  const handleBatchRebootOnus = useCallback(
    (onuIds: string[]) => {
      if (onuIds.length === 0) return;
      appendSyslog(
        'NOTICE',
        'ONU-OAM',
        `Dispatched batch warm reboot to ${onuIds.length} selected ONUs.`
      );
      notify(`${onuIds.length}টি নির্বাচিত ONU রিবুট কমান্ড পাঠানো হয়েছে।`);
    },
    [appendSyslog, notify]
  );

  const handleBatchDeleteOnus = useCallback(
    (onuIds: string[]) => {
      if (onuIds.length === 0) return;
      const idSet = new Set(onuIds);
      const next = onus.filter((o) => !idSet.has(o.id));
      persistOnus(next);
      setUnsavedChanges(true);
      appendSyslog(
        'WARNING',
        'ONU-OAM',
        `Batch de-registered ${onuIds.length} ONUs from OLT table.`
      );
      notify(`${onuIds.length}টি ONU তালিকা থেকে মুছে ফেলা হয়েছে।`);
    },
    [onus, persistOnus, appendSyslog, notify]
  );

  const handleBatchMigrateVlan = useCallback(
    (onuIds: string[], targetVlanId: number) => {
      if (onuIds.length === 0 || !Number.isFinite(targetVlanId) || targetVlanId < 1) return;
      const idSet = new Set(onuIds);
      const next = onus.map((o) => (idSet.has(o.id) ? { ...o, vlanId: targetVlanId } : o));
      persistOnus(next);
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'VLAN',
        `Batch migrated ${onuIds.length} ONUs to VLAN ${targetVlanId}.`
      );
      notify(`${onuIds.length}টি ONU সফলভাবে VLAN ${targetVlanId}-এ স্থানান্তরিত হয়েছে।`);
    },
    [onus, persistOnus, appendSyslog, notify]
  );

  const handleBatchMoveOnus = useCallback(
    (onuIds: string[], targetPonPortId: string, targetVlanId?: number) => {
      if (onuIds.length === 0 || !targetPonPortId) return;
      const idSet = new Set(onuIds);
      const next = onus.map((o) =>
        idSet.has(o.id)
          ? {
              ...o,
              ponPortId: targetPonPortId,
              ...(targetVlanId ? { vlanId: targetVlanId } : {}),
            }
          : o
      );
      persistOnus(next);
      setUnsavedChanges(true);
      appendSyslog(
        'NOTICE',
        'PON-MOVE',
        `Bulk moved ${onuIds.length} ONUs to ${targetPonPortId}${
          targetVlanId ? ` (VLAN ${targetVlanId})` : ''
        }.`
      );
      notify(
        `${onuIds.length}টি ONU সফলভাবে ${targetPonPortId}${
          targetVlanId ? ` ও VLAN ${targetVlanId}` : ''
        }-এ স্থানান্তরিত হয়েছে।`
      );
    },
    [onus, persistOnus, appendSyslog, notify]
  );

  const handleBatchRenameOnus = useCallback(
    (updates: Array<{ id: string; name: string }>) => {
      if (updates.length === 0) return;
      const nameMap = new Map(updates.map((u) => [u.id, u.name]));
      const next = onus.map((o) => (nameMap.has(o.id) ? { ...o, name: nameMap.get(o.id)! } : o));
      persistOnus(next);
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'ONU-OAM',
        `Batch renamed ${updates.length} ONUs using pattern.`
      );
      notify(`${updates.length}টি ONU-র নাম সফলভাবে পরিবর্তন করা হয়েছে।`);
    },
    [onus, persistOnus, appendSyslog, notify]
  );

  const handleUpdatePonThresholds = useCallback(
    (next: PonThresholdConfig) => {
      setPonThresholds(next);
      savePonThresholds(next);
      setUnsavedChanges(true);
      appendSyslog(
        'NOTICE',
        'THRESHOLD',
        `Updated PON thresholds (Rx ${next.defaultMinRxDbm}..${next.defaultMaxRxDbm} dBm, Limit ${next.defaultMaxMbps} Mbps).`
      );
      notify('PON Threshold সতর্কতা সীমা সংরক্ষণ করা হয়েছে।');
    },
    [appendSyslog, notify]
  );

  const handleAcknowledgeAlarm = useCallback(
    (alarmId: string) => {
      setAlarms((prev) =>
        prev.map((a) => (a.id === alarmId ? { ...a, acknowledged: true } : a))
      );
      notify('Alarm acknowledged.');
    },
    [notify]
  );

  const handleClearAlarm = useCallback(
    (alarmId: string) => {
      setAlarms((prev) => prev.filter((a) => a.id !== alarmId));
      notify('Alarm cleared from active table.');
    },
    [notify]
  );

  const persistVlans = (next: VlanEntry[]) => {
    setVlans(next);
    try {
      localStorage.setItem('olt_vlans_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleCreateVlan = (vlan: VlanEntry) => {
    persistVlans([...vlans, vlan].sort((a, b) => a.id - b.id));
    setUnsavedChanges(true);
    appendSyslog('INFO', 'VLAN', `Created VLAN ${vlan.id} (${vlan.name}).`);
    notify(`VLAN ${vlan.id} created.`);
  };

  const handleDeleteVlan = (vlanId: number) => {
    persistVlans(vlans.filter((v) => v.id !== vlanId));
    setUnsavedChanges(true);
    notify(`VLAN ${vlanId} removed.`);
  };

  const handleToggleVlanPort = (vlanId: number, portId: string) => {
    persistVlans(
      vlans.map((v) => {
        if (v.id !== vlanId) return v;
        const isUntagged = v.untaggedPorts.includes(portId);
        const isTagged = v.taggedPorts.includes(portId);
        if (isUntagged) {
          return {
            ...v,
            untaggedPorts: v.untaggedPorts.filter((p) => p !== portId),
            taggedPorts: [...v.taggedPorts, portId],
          };
        }
        if (isTagged) {
          return {
            ...v,
            taggedPorts: v.taggedPorts.filter((p) => p !== portId),
          };
        }
        return {
          ...v,
          untaggedPorts: [...v.untaggedPorts, portId],
        };
      })
    );
    setUnsavedChanges(true);
  };

  const handleCreateDbaProfile = (profile: DbaProfile) => {
    const next = [...dbaProfiles, profile];
    setDbaProfiles(next);
    try {
      localStorage.setItem('olt_dba_v1', JSON.stringify(next));
    } catch {
      // ignore
    }
    setUnsavedChanges(true);
    notify(`DBA profile ${profile.name} created.`);
  };

  const handleResetCounters = useCallback(() => {
    setPorts((prev) =>
      prev.map((p) => ({
        ...p,
        packetsRx: 0,
        packetsTx: 0,
        crcErrors: 0,
        dropErrors: 0,
      }))
    );
    notify('Interface traffic counters cleared.');
  }, [notify]);

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      systemInfo,
      ports,
      vlans,
      dbaProfiles,
      onus,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${systemInfo.hostname}_config_backup.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Configuration backup downloaded.');
  };

  const handleConfirmReboot = () => {
    let progress = 0;
    setRebootingProgress(0);
    const timer = setInterval(() => {
      progress += 20;
      if (progress > 100) {
        clearInterval(timer);
        setRebootingProgress(null);
        setRebootModalOpen(false);
        setSystemInfo((s) => ({ ...s, uptimeSeconds: 12 }));
        appendSyslog('NOTICE', 'SYSTEM', 'OLT chassis warm reboot completed.');
        notify('OLT reboot completed. All PON interfaces restored.');
        return;
      }
      setRebootingProgress(progress);
    }, 550);
  };

  const selectedPort = useMemo(
    () => ports.find((p) => p.id === selectedPortId) || null,
    [ports, selectedPortId]
  );

  // Isolate OltChassis from high-frequency CPU/temperature/uptime ticks inside systemInfo
  const chassisSystemInfo = useMemo<OltSystemInfo>(
    () => systemInfo,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [systemInfo.model, systemInfo.hostname, systemInfo.serialNumber]
  );

  const selectedPortConnectedOnus = useMemo(
    () => (selectedPort ? onus.filter((o) => o.ponPortId === selectedPort.id) : []),
    [onus, selectedPort]
  );

  const inspectedLinePort = useMemo(
    () =>
      inspectedLineOnu
        ? ports.find((p) => p.id === inspectedLineOnu.ponPortId) || null
        : null,
    [inspectedLineOnu, ports]
  );

  const inspectedLineCustomer = useMemo(
    () =>
      inspectedLineOnu
        ? buildCustomerOnuIndex(onus, customers).getCustomerForOnu(inspectedLineOnu)
        : null,
    [inspectedLineOnu, onus, customers]
  );

  // Real-time PON port bandwidth utilization check against user-defined Statistics thresholds
  const bandwidthAlertSummary = useMemo(() => {
    const latestSample = ponTrafficHistory[ponTrafficHistory.length - 1];
    const breached: string[] = [];
    for (const port of ports) {
      if (port.group !== 'PON' || port.status !== 'Up') continue;
      const portOnus = onus.filter((o) => o.ponPortId === port.id);
      const evalInfo = evaluatePonPort(port, portOnus, ponThresholds);
      const liveTotalMbps =
        latestSample?.perPon[port.id]?.totalMbps ?? evalInfo.aggregateMbps;
      const limitMbps = getEffectivePonThreshold(ponThresholds, port.id).maxMbps;
      if (liveTotalMbps > limitMbps) {
        breached.push(`${port.id}: ${liveTotalMbps.toFixed(0)}/${limitMbps} Mbps`);
      }
    }
    return {
      count: breached.length,
      title:
        breached.length > 0
          ? `Bandwidth threshold exceeded — ${breached.join(', ')}`
          : '',
    };
  }, [ports, onus, ponTrafficHistory, ponThresholds]);

  const autoSyncStatus = useMemo(
    () => ({
      enabled: autoSyncConfig.enabled,
      intervalSec: autoSyncConfig.intervalSec,
      lastSyncedAt: autoSyncConfig.lastSyncedAt,
      syncing: autoSyncing,
    }),
    [
      autoSyncConfig.enabled,
      autoSyncConfig.intervalSec,
      autoSyncConfig.lastSyncedAt,
      autoSyncing,
    ]
  );

  const currentSnapshot: OltBackupPayload = useMemo(
    () => ({
      exportedAt: new Date().toISOString(),
      systemInfo,
      ports,
      onus,
      vlans,
      dbaProfiles,
      hardwareSnapshots,
      customers,
    }),
    [systemInfo, ports, onus, vlans, dbaProfiles, hardwareSnapshots, customers]
  );


  const handleClearAllPreviousData = () => {
    setOnus([]);
    setCustomers([]);
    persistFiberSplitters([]);
    persistBillingSummary(null);
    setAlarms([]);
    setDiscoveredOnus([]);
    persistSnapshots([]);
    setSystemInfo((prev) => ({
      ...prev,
      cpuPercent: 0,
      memoryPercent: 0,
      memoryFreeMb: prev.memoryTotalMb,
      temperatureC: 0,
    }));
    setTrafficSeries((prev) => prev.map((pt) => ({ ...pt, txMbps: 0, rxMbps: 0 })));
    setPorts((prev) =>
      prev.map((p) => ({
        ...p,
        rxMbps: 0,
        txMbps: 0,
        packetsRx: 0,
        packetsTx: 0,
        crcErrors: 0,
        dropErrors: 0,
      }))
    );
    try {
      localStorage.setItem('olt_custom_onus_v1', JSON.stringify([]));
      localStorage.setItem('olt_customers_v1', JSON.stringify([]));
      localStorage.setItem('olt_fiber_splitters_v1', JSON.stringify([]));
      localStorage.removeItem('olt_billing_summary_v1');
      localStorage.setItem('olt_clean_slate_v1', 'cleared');
    } catch {
      // ignore storage errors
    }
    setDatasetState('cleared');
    setClearConfirmOpen(false);
    setSyncModalOpen(false);
    setUnsavedChanges(false);
    appendSyslog('WARNING', 'SYSTEM', 'Cleared all previous OLT ONUs, alarms, and customer records.');
    notify('আগের সব OLT ও কাস্টমার তথ্য মুছে ফেলা হয়েছে। এখন নতুন লাইভ ডেটা যুক্ত করুন।');
  };

  const handleAddCustomer = useCallback(
    (customer: CustomerProfile) => {
      persistCustomers([customer, ...customers]);
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'CUSTOMER',
        `Added customer ${customer.fullName} (${customer.customerCode})${
          customer.linkedOnuId ? ` linked to ${customer.linkedOnuId}` : ''
        }.`
      );
      notify(`কাস্টমার ${customer.fullName} যুক্ত হয়েছে।`);
    },
    [customers, persistCustomers, appendSyslog, notify]
  );

  const handleUpdateCustomer = useCallback(
    (id: string, patch: Partial<CustomerProfile>) => {
      persistCustomers(customers.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      setUnsavedChanges(true);
      notify('কাস্টমার তথ্য আপডেট করা হয়েছে।');
    },
    [customers, persistCustomers, notify]
  );

  const handleDeleteCustomer = useCallback(
    (id: string) => {
      const target = customers.find((c) => c.id === id);
      persistCustomers(customers.filter((c) => c.id !== id));
      setUnsavedChanges(true);
      if (target) notify(`কাস্টমার ${target.fullName} মুছে ফেলা হয়েছে।`);
    },
    [customers, persistCustomers, notify]
  );

  const handleAutoImportCustomersFromOnus = useCallback(() => {
    const linkedIds = new Set(customers.map((c) => c.linkedOnuId).filter(Boolean));
    const missing = onus.filter((o) => !linkedIds.has(o.id));
    if (missing.length === 0) {
      notify('সকল নিবন্ধিত ONU ইতিমধ্যে কাস্টমার প্রোফাইলের সাথে যুক্ত আছে।');
      return;
    }
    const maxCodeNum = customers.reduce((max, c) => {
      const m = c.customerCode.match(/^DIP-(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 1000);
    const created: CustomerProfile[] = missing.map((onu, idx) => ({
      id: `cust-auto-${onu.id}`,
      customerCode: `DIP-${maxCodeNum + 1 + idx}`,
      fullName: onu.name.replace(/-/g, ' '),
      phone: `017${String(22000000 + customers.length + idx * 17).padStart(8, '0')}`,
      address: `${onu.location}, Bhola`,
      areaZone: onu.location,
      packageName: onu.downLimitMbps >= 100 ? '100 Mbps Pro' : '40 Mbps Family',
      monthlyFeeBdt: onu.downLimitMbps >= 100 ? 1500 : 800,
      billingStatus: onu.status === 'Offline' ? 'Suspended' : 'Active',
      portalUrl: onu.customerWebUrl || primaryCustomerUrl,
      linkedOnuId: onu.id,
      installationDate: new Date().toISOString().slice(0, 10),
    }));
    persistCustomers([...customers, ...created]);
    setUnsavedChanges(true);
    appendSyslog(
      'INFO',
      'CUSTOMER',
      `Auto-imported ${created.length} customers linked to OLT ONUs.`
    );
    notify(`${created.length} জন নতুন কাস্টমার ONU-সহ যুক্ত হয়েছে।`);
  }, [customers, onus, primaryCustomerUrl, persistCustomers, appendSyslog, notify]);

  const handleAddSplitter = useCallback(
    (payload: Omit<FiberSplitterUnit, 'id' | 'createdAt' | 'updatedAt'>) => {
      const nowIso = new Date().toISOString();
      const created: FiberSplitterUnit = {
        ...payload,
        capacity: payload.capacity || parseSplitterCapacity(payload.ratio),
        id: `spl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      persistFiberSplitters([created, ...fiberSplitters]);
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'SPLITTER',
        `Mapped fiber splitter ${created.name} (${created.ratio}) to ${created.ponPortId}.`
      );
      notify(`স্প্লিটার ${created.name} (${created.ratio}) ${created.ponPortId}-এ যুক্ত হয়েছে।`);
    },
    [fiberSplitters, persistFiberSplitters, appendSyslog, notify]
  );

  const handleUpdateSplitter = useCallback(
    (splitterId: string, patch: Partial<Omit<FiberSplitterUnit, 'id' | 'createdAt'>>) => {
      const target = fiberSplitters.find((s) => s.id === splitterId);
      if (!target) return;
      const nextRatio = patch.ratio || target.ratio;
      const updatedSplitter: FiberSplitterUnit = {
        ...target,
        ...patch,
        ratio: nextRatio,
        capacity: patch.capacity || parseSplitterCapacity(nextRatio),
        updatedAt: new Date().toISOString(),
      };
      persistFiberSplitters(
        fiberSplitters.map((s) => (s.id === splitterId ? updatedSplitter : s))
      );

      // Keep ONUs explicitly assigned to this splitter synchronized with PON/ratio/TG updates
      const hasLinkedOnus = onus.some((o) => o.fiberRoute?.splitterId === splitterId);
      if (hasLinkedOnus) {
        persistOnus(
          onus.map((o) => {
            if (o.fiberRoute?.splitterId !== splitterId) return o;
            return {
              ...o,
              ponPortId: updatedSplitter.ponPortId,
              splitterRatio: updatedSplitter.ratio,
              fiberRoute: {
                ...(o.fiberRoute || {}),
                splitterId: updatedSplitter.id,
                splitterName: updatedSplitter.name,
                primaryTjName: updatedSplitter.tgBoxName,
              },
            };
          })
        );
      }

      setUnsavedChanges(true);
      notify(`স্প্লিটার ${updatedSplitter.name} আপডেট হয়েছে।`);
    },
    [fiberSplitters, onus, persistFiberSplitters, persistOnus, notify]
  );

  const handleDeleteSplitter = useCallback(
    (splitterId: string) => {
      const target = fiberSplitters.find((s) => s.id === splitterId);
      persistFiberSplitters(fiberSplitters.filter((s) => s.id !== splitterId));
      if (onus.some((o) => o.fiberRoute?.splitterId === splitterId)) {
        persistOnus(
          onus.map((o) => {
            if (o.fiberRoute?.splitterId !== splitterId) return o;
            const nextRoute = { ...(o.fiberRoute || {}) };
            delete nextRoute.splitterId;
            return { ...o, fiberRoute: nextRoute };
          })
        );
      }
      setUnsavedChanges(true);
      if (target) notify(`স্প্লিটার ${target.name} মুছে ফেলা হয়েছে।`);
    },
    [fiberSplitters, onus, persistFiberSplitters, persistOnus, notify]
  );

  const handleAutoGenerateSplitters = useCallback(() => {
    const nextSplitters = deriveSplittersFromOnus(onus, ports, fiberSplitters);
    const addedCount = Math.max(0, nextSplitters.length - fiberSplitters.length);
    persistFiberSplitters(nextSplitters);

    // Also attach splitterId onto unmapped ONUs whose TG+ratio or splitterName matches a splitter
    const byName = new Map<string, FiberSplitterUnit>();
    const byTgRatio = new Map<string, FiberSplitterUnit>();
    for (const sp of nextSplitters) {
      byName.set(`${sp.ponPortId}::${sp.name.trim().toLowerCase()}`, sp);
      byTgRatio.set(`${sp.ponPortId}::${sp.tgBoxName.trim().toLowerCase()}::${sp.ratio}`, sp);
    }

    let linkedOnus = 0;
    const nextOnus = onus.map((o) => {
      if (o.fiberRoute?.splitterId && nextSplitters.some((s) => s.id === o.fiberRoute?.splitterId)) {
        return o;
      }
      const ponId = o.ponPortId || 'PON1';
      const customName = o.fiberRoute?.splitterName?.trim().toLowerCase();
      const area = (o.location || ponId).split('(')[0].trim() || 'General Zone';
      const tg = (o.fiberRoute?.primaryTjName?.trim() || `TG-${ponId} (${area})`).toLowerCase();
      const ratio = o.splitterRatio || '1:8';
      const match =
        (customName ? byName.get(`${ponId}::${customName}`) : undefined) ||
        byTgRatio.get(`${ponId}::${tg}::${ratio}`);
      if (!match) return o;
      linkedOnus += 1;
      return {
        ...o,
        fiberRoute: {
          ...(o.fiberRoute || {}),
          splitterId: match.id,
          splitterName: match.name,
          primaryTjName: o.fiberRoute?.primaryTjName || match.tgBoxName,
        },
      };
    });

    if (linkedOnus > 0) {
      persistOnus(nextOnus);
    }
    setUnsavedChanges(true);
    notify(
      `${addedCount}টি নতুন স্প্লিটার তৈরি হয়েছে এবং ${linkedOnus}টি ONU স্প্লিটারে ম্যাপ হয়েছে।`
    );
  }, [onus, ports, fiberSplitters, persistFiberSplitters, persistOnus, notify]);

  const handleAssignOnuToSplitter = useCallback(
    (onuId: string, splitter: FiberSplitterUnit, coreSlot?: number) => {
      const targetOnu = onus.find((o) => o.id === onuId);
      if (!targetOnu) return;
      persistOnus(
        onus.map((o) =>
          o.id === onuId
            ? {
                ...o,
                ponPortId: splitter.ponPortId,
                splitterRatio: splitter.ratio,
                fiberRoute: {
                  ...(o.fiberRoute || {}),
                  splitterId: splitter.id,
                  splitterName: splitter.name,
                  primaryTjName: splitter.tgBoxName,
                  ...(coreSlot ? { splitterCoreNumber: coreSlot } : {}),
                },
              }
            : o
        )
      );
      setUnsavedChanges(true);
      notify(
        `${targetOnu.name} → ${splitter.name}${coreSlot ? ` (Core #${coreSlot})` : ''}-এ যুক্ত হয়েছে।`
      );
    },
    [onus, persistOnus, notify]
  );

  const handleUnassignOnuFromSplitter = useCallback(
    (onuId: string) => {
      const targetOnu = onus.find((o) => o.id === onuId);
      if (!targetOnu) return;
      persistOnus(
        onus.map((o) => {
          if (o.id !== onuId) return o;
          const nextRoute = { ...(o.fiberRoute || {}) };
          delete nextRoute.splitterId;
          delete nextRoute.splitterName;
          delete nextRoute.splitterCoreNumber;
          return { ...o, fiberRoute: nextRoute };
        })
      );
      setUnsavedChanges(true);
      notify(`${targetOnu.name} স্প্লিটার থেকে সরানো হয়েছে।`);
    },
    [onus, persistOnus, notify]
  );

  const handleReconcileCustomerLinks = useCallback(() => {
    const result = reconcileCustomerOnuLinks(onus, customers);
    persistCustomers(result.updatedCustomers);
    setUnsavedChanges(true);
    appendSyslog(
      'INFO',
      'RECONCILE',
      `Reconciled Customer <-> ONU links: ${result.repairedCount} repaired, ${result.newlyLinkedCount} newly linked.`
    );
    notify(
      `কাস্টমার ↔ ONU যাচাই সম্পন্ন: ${result.repairedCount}টি ত্রুটি সংশোধন ও ${result.newlyLinkedCount}টি নতুন লিংক হয়েছে।`
    );
  }, [onus, customers, persistCustomers, appendSyslog, notify]);

  const persistCustomerLinks = (next: CustomerWebLink[]) => {
    setCustomerLinks(next);
    try {
      localStorage.setItem('olt_customer_web_links_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const persistSnapshots = (next: HardwareHealthSnapshot[]) => {
    setHardwareSnapshots(next);
    try {
      localStorage.setItem('olt_hardware_snapshots_v1', JSON.stringify(next.slice(0, 12)));
    } catch {
      // ignore quota errors
    }
  };

  const handleAddHardwareSnapshot = (snap: HardwareHealthSnapshot) => {
    persistSnapshots([snap, ...hardwareSnapshots]);
    setUnsavedChanges(true);
    appendSyslog(
      'INFO',
      'HEALTH-CAM',
      `Captured ${snap.targetType} snapshot for ${snap.targetLabel} (${snap.healthStatus}).`
    );
    notify(`Saved Hardware Health snapshot for ${snap.targetLabel}.`);
  };

  const handleDeleteHardwareSnapshot = (id: string) => {
    persistSnapshots(hardwareSnapshots.filter((s) => s.id !== id));
    notify('Hardware health snapshot removed.');
  };

  const handleRestoreSnapshot = (payload: OltBackupPayload) => {
    setSystemInfo(payload.systemInfo);
    setPorts(payload.ports);
    setOnus(payload.onus);
    if (payload.vlans) setVlans(payload.vlans);
    if (payload.dbaProfiles) setDbaProfiles(payload.dbaProfiles);
    if (payload.hardwareSnapshots) persistSnapshots(payload.hardwareSnapshots);
    if (payload.customers) persistCustomers(payload.customers);
    setUnsavedChanges(true);
    appendSyslog('NOTICE', 'BACKUP', 'Restored OLT configuration snapshot from Google Drive.');
  };

  const handleApplyUnifiedSync = ({
    onus: incomingOnus,
    customers: incomingCustomers,
    billingSummary: incomingBillingSummary,
    mode,
    sysPatch,
    silent = false,
  }: {
    onus?: OnuDevice[];
    customers?: CustomerProfile[];
    billingSummary?: BillingPortalSummary | null;
    mode: 'merge' | 'replace';
    sysPatch?: Partial<OltSystemInfo>;
    silent?: boolean;
  }) => {
    const isLeavingDemo = datasetState === 'demo';
    const replaceOnus =
      mode === 'replace' || isLeavingDemo || (incomingOnus ? incomingOnus.length >= 10 : false);
    const replaceCustomers =
      mode === 'replace' ||
      isLeavingDemo ||
      (incomingCustomers ? incomingCustomers.length >= 20 : false);

    let finalOnus = onus;
    if (incomingOnus && incomingOnus.length > 0) {
      if (replaceOnus) {
        finalOnus = incomingOnus;
      } else {
        const byHostMac = new Map<string, OnuDevice>();
        for (const existing of onus) {
          byHostMac.set(`${existing.oltHost || 'primary'}::${existing.mac.toUpperCase()}`, existing);
        }
        for (const inc of incomingOnus) {
          byHostMac.set(`${inc.oltHost || 'primary'}::${inc.mac.toUpperCase()}`, inc);
        }
        finalOnus = Array.from(byHostMac.values());
      }
      persistOnus(finalOnus);
    }

    let finalCustomers = customers;
    if (incomingCustomers && incomingCustomers.length > 0) {
      const prevByCode = new Map<string, CustomerProfile>();
      for (const existing of customers) {
        prevByCode.set(existing.customerCode.toLowerCase(), existing);
      }
      const validOnuIdSet = new Set(finalOnus.map((o) => o.id));

      if (replaceCustomers) {
        finalCustomers = incomingCustomers.map((inc) => {
          if (inc.linkedOnuId) return inc;
          const prev = prevByCode.get(inc.customerCode.toLowerCase());
          const preservedLink =
            prev?.linkedOnuId && validOnuIdSet.has(prev.linkedOnuId) ? prev.linkedOnuId : null;
          return preservedLink ? { ...inc, linkedOnuId: preservedLink } : inc;
        });
      } else {
        const byCode = new Map<string, CustomerProfile>(prevByCode);
        for (const inc of incomingCustomers) {
          const prev = byCode.get(inc.customerCode.toLowerCase());
          const preservedLink =
            prev?.linkedOnuId && validOnuIdSet.has(prev.linkedOnuId) ? prev.linkedOnuId : null;
          byCode.set(inc.customerCode.toLowerCase(), {
            ...prev,
            ...inc,
            id: prev?.id || inc.id,
            linkedOnuId: inc.linkedOnuId ?? preservedLink ?? null,
          });
        }
        finalCustomers = Array.from(byCode.values());
      }
      persistCustomers(finalCustomers);
    } else if (incomingOnus && incomingOnus.length > 0) {
      if (isLeavingDemo) {
        // Clear fake demo customers when first real OLT sync arrives without Billing rows yet
        finalCustomers = [];
        persistCustomers([]);
      } else if (customers.length > 0) {
        // Re-link customers cleanly via deterministic 1-to-1 MAC / Code / PortHint matcher
        const reconciled = reconcileCustomerOnuLinks(finalOnus, customers);
        if (reconciled.repairedCount > 0 || reconciled.newlyLinkedCount > 0) {
          finalCustomers = reconciled.updatedCustomers;
          persistCustomers(finalCustomers);
        }
      }
    }

    if (incomingOnus && incomingOnus.length > 0 && fiberSplitters.length > 0) {
      const mergedSplitters = deriveSplittersFromOnus(finalOnus, ports, fiberSplitters);
      if (mergedSplitters.length !== fiberSplitters.length) {
        persistFiberSplitters(mergedSplitters);
      }
    }

    if (mode === 'replace' || isLeavingDemo) {
      setAlarms([]);
      persistDiscoveredOnus(
        discoveredOnus.filter((d) => Boolean(d.source))
      );
    }
    if ((incomingOnus && incomingOnus.length > 0) || (incomingCustomers && incomingCustomers.length > 0)) {
      try {
        localStorage.setItem('olt_clean_slate_v1', 'custom');
      } catch {
        // ignore
      }
      setDatasetState('custom');
    }

    if (incomingBillingSummary) {
      persistBillingSummary(incomingBillingSummary);
    }

    if (sysPatch) {
      setSystemInfo((prev) => ({ ...prev, ...sysPatch }));
    }
    if (!silent) {
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'UNIFIED-SYNC',
        `Synced OLT (${incomingOnus?.length || 0} ONUs) + Billing (${incomingCustomers?.length || 0} Customers) in ${mode} mode.`
      );
      notify(
        `একসাথে সিঙ্ক সম্পন্ন: ${incomingOnus?.length || 0}টি ONU ও ${
          incomingCustomers?.length || 0
        } জন বিলিং কাস্টমার আপডেট হয়েছে।`
      );
    }
  };

  const persistAutoSyncToStorageAndServer = useCallback((next: AutoSyncConfig) => {
    try {
      localStorage.setItem('olt_auto_sync_v1', JSON.stringify(next));
      if (next.oltUrl) localStorage.setItem('olt_portal_url', next.oltUrl);
      if (next.billingUrl) localStorage.setItem('olt_primary_customer_url_v1', next.billingUrl);
    } catch {
      // ignore storage errors
    }
    fetch('/api/portals/fixed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: next.enabled,
        fixedPermanent: Boolean(next.fixedPermanent),
        intervalSec: next.intervalSec || 60,
        oltUrl: next.oltUrl,
        oltUsername: next.oltUsername,
        oltPassword: next.oltPassword,
        secondaryOltUrl: next.secondaryOltUrl,
        secondaryOltUsername: next.secondaryOltUsername,
        secondaryOltPassword: next.secondaryOltPassword,
        billingUrl: next.billingUrl,
        billingUsername: next.billingUsername,
        billingPassword: next.billingPassword,
      }),
    }).catch(() => undefined);
  }, []);

  const handleUpdateAutoSyncConfig = useCallback(
    (next: AutoSyncConfig) => {
      setAutoSyncConfig(next);
      if (next.oltUrl && next.oltUrl !== oltPortalUrl) setOltPortalUrl(next.oltUrl);
      if (next.billingUrl && next.billingUrl !== primaryCustomerUrl) {
        setPrimaryCustomerUrl(next.billingUrl);
      }
      persistAutoSyncToStorageAndServer(next);
      if (next.enabled) {
        setManualSyncTick((t) => t + 1);
      }
    },
    [oltPortalUrl, primaryCustomerUrl, persistAutoSyncToStorageAndServer]
  );

  // Keep latest state accessible for guarded background auto-sync
  const latestSyncRefs = useRef({
    onus,
    customers,
    primaryCustomerUrl,
    applySync: handleApplyUnifiedSync,
  });
  latestSyncRefs.current = {
    onus,
    customers,
    primaryCustomerUrl,
    applySync: handleApplyUnifiedSync,
  };

  useEffect(() => {
    if (!autoSyncConfig.enabled) return;
    const ms = Math.max(15, autoSyncConfig.intervalSec) * 1000;
    let cancelled = false;

    const runCycle = async () => {
      if (autoSyncInFlightRef.current || cancelled) return;
      autoSyncInFlightRef.current = true;
      setAutoSyncing(true);
      try {
        const [oltResp, olt2Resp, billingResp] = await Promise.all([
          autoSyncConfig.oltUrl
            ? postJsonWithRetry<{
                ok?: boolean;
                rawText?: string;
                message?: string;
                cloudUnreachable?: boolean;
                timedOut?: boolean;
                sysInfoPatch?: Record<string, number | string>;
              }>(
                '/api/olt/sync',
                {
                  url: autoSyncConfig.oltUrl,
                  username: autoSyncConfig.oltUsername || undefined,
                  password: autoSyncConfig.oltPassword || undefined,
                  oltSlot: 'primary',
                },
                'OLT-1 sync failed.'
              )
            : Promise.resolve(null),
          autoSyncConfig.secondaryOltUrl
            ? postJsonWithRetry<{
                ok?: boolean;
                rawText?: string;
                message?: string;
                cloudUnreachable?: boolean;
                timedOut?: boolean;
                sysInfoPatch?: Record<string, number | string>;
              }>(
                '/api/olt/sync',
                {
                  url: autoSyncConfig.secondaryOltUrl,
                  username: (autoSyncConfig.secondaryOltUsername || autoSyncConfig.oltUsername) || undefined,
                  password: autoSyncConfig.secondaryOltPassword || autoSyncConfig.oltPassword || undefined,
                  oltSlot: 'secondary',
                },
                'OLT-2 (103.148.72.28) sync failed.'
              )
            : Promise.resolve(null),
          autoSyncConfig.billingUrl
            ? postJsonWithRetry<{
                ok?: boolean;
                rawText?: string;
                message?: string;
                sessionUrl?: string;
                loggedIn?: boolean;
                billingSummary?: BillingPortalSummary;
              }>(
                '/api/billing/sync',
                {
                  url: autoSyncConfig.billingUrl,
                  username: autoSyncConfig.billingUsername || undefined,
                  password: autoSyncConfig.billingPassword || undefined,
                },
                'Billing sync failed.'
              )
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        const parsedOlt1 =
          oltResp?.rawText && typeof oltResp.rawText === 'string'
            ? parseOltBulkText(oltResp.rawText)
            : { onus: [] as OnuDevice[] };

        const parsedOlt2 =
          olt2Resp?.rawText && typeof olt2Resp.rawText === 'string'
            ? parseOltBulkText(olt2Resp.rawText)
            : { onus: [] as OnuDevice[] };

        const parsedBilling =
          billingResp?.rawText && typeof billingResp.rawText === 'string'
            ? parseBillingCustomersText(
                billingResp.rawText,
                billingResp.sessionUrl ||
                  autoSyncConfig.billingUrl ||
                  latestSyncRefs.current.primaryCustomerUrl
              )
            : { rows: [], extractedOnus: [] as OnuDevice[] };

        const mergedOnusMap = new Map<string, OnuDevice>();
        for (const o of parsedOlt1.onus) {
          mergedOnusMap.set(`${o.oltHost || 'primary'}::${o.mac.toUpperCase()}`, o);
        }
        for (const o of parsedOlt2.onus) {
          mergedOnusMap.set(`${o.oltHost || '103.148.72.28'}::${o.mac.toUpperCase()}`, o);
        }
        for (const o of parsedBilling.extractedOnus || []) {
          const macUp = o.mac.toUpperCase();
          const alreadyExists = Array.from(mergedOnusMap.values()).some(
            (existing) => existing.mac.toUpperCase() === macUp
          );
          if (!alreadyExists) {
            mergedOnusMap.set(`${o.oltHost || 'primary'}::${macUp}`, o);
          }
        }
        const incomingOnus = Array.from(mergedOnusMap.values());
        const effectiveOnus =
          incomingOnus.length > 0 ? incomingOnus : latestSyncRefs.current.onus;

        const linked =
          parsedBilling.rows.length > 0
            ? autoLinkCustomersWithOnus(
                parsedBilling.rows,
                effectiveOnus,
                latestSyncRefs.current.customers
              )
            : { customers: [] as CustomerProfile[], linkedCount: 0 };

        if (
          incomingOnus.length > 0 ||
          linked.customers.length > 0 ||
          billingResp?.billingSummary
        ) {
          latestSyncRefs.current.applySync({
            onus: incomingOnus.length > 0 ? incomingOnus : undefined,
            customers: linked.customers.length > 0 ? linked.customers : undefined,
            billingSummary: billingResp?.billingSummary || undefined,
            mode: 'merge',
            sysPatch: oltResp?.sysInfoPatch,
            silent: true,
          });
        }

        const nextSessionUrl =
          billingResp?.loggedIn && typeof billingResp.sessionUrl === 'string'
            ? billingResp.sessionUrl
            : undefined;
        if (nextSessionUrl && nextSessionUrl !== latestSyncRefs.current.primaryCustomerUrl) {
          setPrimaryCustomerUrl(nextSessionUrl);
          try {
            localStorage.setItem('olt_primary_customer_url_v1', nextSessionUrl);
          } catch {
            // ignore
          }
        }

        const oltStatus: AutoSyncConfig['lastOltStatus'] = oltResp?.ok
          ? 'ok'
          : oltResp?.cloudUnreachable || oltResp?.timedOut
          ? 'blocked'
          : oltResp
          ? 'auth-error'
          : 'idle';
        const secondaryOltStatus: AutoSyncConfig['lastSecondaryOltStatus'] = olt2Resp?.ok
          ? 'ok'
          : olt2Resp?.cloudUnreachable || olt2Resp?.timedOut
          ? 'blocked'
          : olt2Resp
          ? 'auth-error'
          : 'idle';
        const billingStatus: AutoSyncConfig['lastBillingStatus'] = billingResp?.ok
          ? 'ok'
          : /2-FA|OTP|২-ফ্যাক্টর/i.test(String(billingResp?.message || ''))
          ? '2fa'
          : billingResp?.loggedIn
          ? 'ok'
          : billingResp
          ? 'auth-error'
          : 'idle';

        const nowStr = new Date().toLocaleTimeString();
        setAutoSyncConfig((prev) => {
          const updated: AutoSyncConfig = {
            ...prev,
            ...(nextSessionUrl ? { billingUrl: nextSessionUrl } : {}),
            lastSyncedAt: nowStr,
            lastOltStatus: oltStatus,
            lastSecondaryOltStatus: secondaryOltStatus,
            lastBillingStatus: billingStatus,
            lastOltMessage: typeof oltResp?.message === 'string' ? oltResp.message : undefined,
            lastSecondaryOltMessage:
              typeof olt2Resp?.message === 'string' ? olt2Resp.message : undefined,
            lastBillingMessage:
              typeof billingResp?.message === 'string' ? billingResp.message : undefined,
          };
          try {
            localStorage.setItem('olt_auto_sync_v1', JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });
      } finally {
        autoSyncInFlightRef.current = false;
        if (!cancelled) setAutoSyncing(false);
      }
    };

    const initialTimer = setTimeout(runCycle, 350);
    const timer = setInterval(runCycle, ms);
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [
    autoSyncConfig.enabled,
    autoSyncConfig.intervalSec,
    autoSyncConfig.oltUrl,
    autoSyncConfig.oltUsername,
    autoSyncConfig.oltPassword,
    autoSyncConfig.secondaryOltUrl,
    autoSyncConfig.secondaryOltUsername,
    autoSyncConfig.secondaryOltPassword,
    autoSyncConfig.billingUrl,
    autoSyncConfig.billingUsername,
    autoSyncConfig.billingPassword,
    manualSyncTick,
  ]);

  // Notify once if Firestore daily write quota is temporarily reached while keeping local/server backup running
  useEffect(() => {
    let notified = false;
    const onQuotaPaused = () => {
      if (notified) return;
      notified = true;
      notify(
        'Firestore দৈনিক ফ্রি Write কোটা সীমা পূর্ণ হয়েছে (আগামীকাল রিসেট হবে)। আপনার OLT ও কাস্টমার ডেটা লোকাল ও সার্ভার ব্যাকআপে নিরাপদ রয়েছে।'
      );
    };
    window.addEventListener('olt-firestore-quota-exceeded', onQuotaPaused);
    return () => window.removeEventListener('olt-firestore-quota-exceeded', onQuotaPaused);
  }, [notify]);

  // Persist active workspace state to server backup (and throttled Firestore backup) without firing on tab switches
  useEffect(() => {
    if (datasetState === 'demo') return;
    if (hasPendingServerResync()) return;
    if (skipWorkspacePersistRef.current) {
      skipWorkspacePersistRef.current = false;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      if (cancelled) return;
      const snapshotPayload = {
        datasetState,
        onus,
        customers,
        fiberSplitters,
        discoveredOnus,
        vlans,
        dbaProfiles,
        ponThresholds,
        billingSummary,
        activeTab,
        oltPortalUrl,
        primaryCustomerUrl,
      };
      const clientHandlesFirestore = Boolean(auth.currentUser?.emailVerified);
      if (clientHandlesFirestore) {
        void saveWorkspaceSnapshotClientToFirestore(snapshotPayload).catch(() => undefined);
        if (onus.length > 0 || customers.length > 0) {
          void saveWorkspaceChunksClientToFirestore({
            onus,
            customers,
            updatedAtMs: Date.now(),
          }).catch(() => undefined);
        }
      }
      fetch('/api/workspace/state', {
        method: 'POST',
        headers: idToken
          ? {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            }
          : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...snapshotPayload,
          // Avoid double-writing the same ~500KB snapshot on both client and server
          skipFirestore: clientHandlesFirestore,
        }),
      })
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`HTTP ${r.status}`);
          }
          return (await r.json()) as { ok?: boolean; updatedAtMs?: number };
        })
        .then((res: { ok?: boolean; updatedAtMs?: number }) => {
          if (res?.ok && res.updatedAtMs) {
            try {
              localStorage.setItem('olt_workspace_updated_at_v1', String(res.updatedAtMs));
            } catch {
              // ignore
            }
          }
        })
        .catch((err: unknown) => {
          if (typeof navigator === 'undefined' || navigator.onLine) {
            recordAppDiagnosticLog({
              severity: 'WARNING',
              category: 'sync-failure',
              module: 'PWA/SYNC',
              message: `Workspace state backup sync failed: ${
                err instanceof Error ? err.message : 'Network error'
              }`,
            });
          }
        });
    }, 3500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    datasetState,
    onus,
    customers,
    fiberSplitters,
    discoveredOnus,
    vlans,
    dbaProfiles,
    ponThresholds,
    billingSummary,
    oltPortalUrl,
    primaryCustomerUrl,
    // activeTab deliberately excluded so clicking sidebar views never consumes Firestore write units
  ]);

  const handleLoginSuccess = (
    operatorName: string,
    rememberDevice: boolean,
    options?: {
      role?: AppSessionRole;
      staffId?: string;
      staffPhone?: string;
      targetTab?: NavTab;
      profile?: Partial<UserAccountProfile>;
    }
  ) => {
    const role: AppSessionRole =
      options?.role === 'staff' ? 'staff' : options?.role === 'member' ? 'member' : 'admin';
    const staffPhone = options?.staffPhone || options?.profile?.phone;
    markSessionUnlocked(operatorName, rememberDevice, {
      role,
      staffId: options?.staffId,
      staffPhone,
      profile: options?.profile,
    });
    setAuthSession({
      unlocked: true,
      operatorName,
      role,
      staffId: options?.staffId,
      staffPhone,
      userId: options?.profile?.id,
      fullName: options?.profile?.fullName,
      email: options?.profile?.email,
      accountRole: options?.profile?.role,
      areaZone: options?.profile?.areaZone,
      bio: options?.profile?.bio,
      createdAt: options?.profile?.createdAt,
    });
    if (role === 'staff') {
      setActiveTab('field-staff');
      setShowErpHub(false);
    } else if (options?.targetTab) {
      setActiveTab(options.targetTab);
      try {
        localStorage.setItem('olt_active_tab_v1', options.targetTab);
      } catch {
        // ignore
      }
      setShowErpHub(false);
    } else if (role === 'member') {
      setActiveTab('my-dashboard');
      try {
        localStorage.setItem('olt_active_tab_v1', 'my-dashboard');
      } catch {
        // ignore
      }
      setShowErpHub(false);
    } else {
      setShowErpHub(true);
    }
    setMobileSidebarOpen(false);
    appendSyslog(
      'INFO',
      'AUTH',
      `${
        role === 'staff' ? 'Field Staff' : role === 'member' ? 'User' : 'Operator'
      } ${operatorName} logged in to OLT console.`
    );
  };

  const handleUpdateSessionProfile = useCallback(
    (patch: Partial<UserAccountProfile>) => {
      setAuthSession((prev) => {
        const next: AppSessionState = {
          ...prev,
          userId: patch.id ?? prev.userId,
          fullName: patch.fullName ?? prev.fullName,
          email: patch.email ?? prev.email,
          staffPhone: patch.phone ?? prev.staffPhone,
          accountRole: patch.role ?? prev.accountRole,
          areaZone: patch.areaZone ?? prev.areaZone,
          bio: patch.bio ?? prev.bio,
          createdAt: patch.createdAt ?? prev.createdAt,
        };
        let remembered = true;
        try {
          remembered = localStorage.getItem('olt_remember_device_v1') === 'true';
        } catch {
          // ignore
        }
        markSessionUnlocked(next.operatorName, remembered, {
          role: next.role,
          staffId: next.staffId,
          staffPhone: next.staffPhone,
          profile: {
            id: next.userId || '',
            username: next.operatorName,
            email: next.email || '',
            fullName: next.fullName || next.operatorName,
            phone: next.staffPhone || '',
            role: next.accountRole || 'Operator',
            areaZone: next.areaZone || 'Bhola Sadar',
            bio: next.bio || '',
            createdAt: next.createdAt || '',
          },
        });
        return next;
      });
    },
    []
  );

  const handleLockApp = useCallback(() => {
    lockOltAppSession();
    setShowErpHub(false);
    setMobileSidebarOpen(false);
    setAuthSession((prev) => ({
      unlocked: false,
      operatorName: prev.operatorName,
      role: prev.role,
    }));
    notify(lang === 'bn' ? 'অ্যাপ লক করা হয়েছে।' : 'OLT console locked.');
  }, [lang, notify]);

  // Monitor Firebase operator session & sync helper
  useEffect(() => {
    const unsub = onAuthStateChanged(
      auth,
      (user) => {
        setFirebaseUserEmail(user?.email || null);
      },
      (err) => {
        console.warn('Firebase auth check skipped safely:', formatFirebaseAuthError(err));
      }
    );
    return () => unsub();
  }, []);

  const handleSignInFirebase = useCallback(async () => {
    try {
      const user = await signInFirebaseOperator();
      if (user) {
        setFirebaseUserEmail(user.email || 'Connected');
        const count = await syncCustomersToFirestore(
          latestSyncRefs.current.customers,
          latestSyncRefs.current.onus
        );
        notify(`Firebase Cloud Sync সক্রিয়: ${count} জন কাস্টমার সিঙ্ক হয়েছে।`);
      }
    } catch (err) {
      notify(`Cloud Sign-In failed: ${formatFirebaseAuthError(err)}`);
    }
  }, [notify]);

  const handleSignOutFirebase = useCallback(async () => {
    try {
      await signOutFirebaseOperator();
      setFirebaseUserEmail(null);
      notify('Firebase Cloud Sync disconnected.');
    } catch {
      // ignore sign-out error
    }
  }, [notify]);

  const handleUpdateCustomerSpeedLink = useCallback(
    (
      customerCode: string,
      patch: { speedTestUrl?: string; autoSpeedTestEnabled?: boolean }
    ) => {
      saveCustomerSpeedPref(customerCode, patch);
      setCustomers((prev) => {
        const targetLower = customerCode.trim().toLowerCase();
        const next = prev.map((c) =>
          c.customerCode.trim().toLowerCase() === targetLower ? { ...c, ...patch } : c
        );
        try {
          localStorage.setItem('olt_customers_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      notify(`Customer ${customerCode}-এর সাথে Lifetime Speed Test Link সংযুক্ত হয়েছে।`);
    },
    [notify]
  );

  const handleSaveSpeedTestResult = useCallback(
    (result: SpeedTestResult) => {
      try {
        const raw = localStorage.getItem('olt_speed_tests_v1');
        const list = raw ? (JSON.parse(raw) as SpeedTestResult[]) : [];
        const next = [result, ...(Array.isArray(list) ? list : [])].slice(0, 40);
        localStorage.setItem('olt_speed_tests_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      saveCustomerSpeedPref(result.customerCode, {
        lastSpeedTestAt: result.measuredAt,
        lastSpeedDownMbps: result.downloadMbps,
        lastSpeedUpMbps: result.uploadMbps,
        lastSpeedPingMs: result.pingMs,
      });
      setCustomers((prev) => {
        const codeLower = result.customerCode.trim().toLowerCase();
        const next = prev.map((c) =>
          c.id === result.customerId || c.customerCode.trim().toLowerCase() === codeLower
            ? {
                ...c,
                lastSpeedTestAt: result.measuredAt,
                lastSpeedDownMbps: result.downloadMbps,
                lastSpeedUpMbps: result.uploadMbps,
                lastSpeedPingMs: result.pingMs,
              }
            : c
        );
        try {
          localStorage.setItem('olt_customers_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      void saveSpeedTestResultToFirestore(result).catch(() => undefined);
      appendSyslog(
        'INFO',
        'SPEED-TEST',
        `Customer ${result.customerCode} (${result.customerName}): ↓${result.downloadMbps}M / ↑${result.uploadMbps}M · Ping ${result.pingMs}ms · Rx ${result.rxPowerDbm} dBm.`
      );
    },
    [appendSyslog]
  );

  // Detect sudden ONU Rx Power drop (> 3 dBm within 5 minutes) or sudden LOS transition
  useEffect(() => {
    if (onus.length === 0) return;
    const nowMs = Date.now();
    const fiveMinMs = 5 * 60 * 1000;
    const newlyDetected: FiberHealthAlert[] = [];

    for (const o of onus) {
      const prevHist = rxHistoryRef.current[o.id] || [];
      const recent = prevHist.filter((pt) => nowMs - pt.ts <= fiveMinMs);
      const validRxPoints = recent.filter((pt): pt is { ts: number; rx: number; status: OnuDevice['status'] } => pt.rx !== null);
      const maxRecentRx = validRxPoints.reduce<number | null>(
        (max, pt) => (max === null || pt.rx > max ? pt.rx : max),
        null
      );
      const hadOnlineRecently = recent.some((pt) => pt.status === 'Online');

      if (o.rxPowerDbm !== null && maxRecentRx !== null) {
        const drop = Number((maxRecentRx - o.rxPowerDbm).toFixed(2));
        if (drop > 3) {
          newlyDetected.push({
            id: `fha-${o.id}-${Math.floor(nowMs / fiveMinMs)}`,
            onuId: o.id,
            onuName: o.name,
            onuMac: o.mac,
            ponPortId: o.ponPortId,
            previousRxDbm: maxRecentRx,
            currentRxDbm: o.rxPowerDbm,
            dropDbm: drop,
            distanceMeters: Math.round(o.distanceKm * 1000),
            severity: drop >= 6 || o.rxPowerDbm < -27 ? 'critical' : 'warning',
            reason: `Sudden Rx drop of ${drop.toFixed(2)} dBm in 5m`,
            detectedAt: new Date(nowMs).toLocaleTimeString(),
            acknowledged: false,
          });
        }
      } else if (o.status === 'LOS' && hadOnlineRecently && maxRecentRx !== null) {
        const lossDrop = Number(Math.abs(-35 - maxRecentRx).toFixed(2));
        newlyDetected.push({
          id: `fha-${o.id}-${Math.floor(nowMs / fiveMinMs)}`,
          onuId: o.id,
          onuName: o.name,
          onuMac: o.mac,
          ponPortId: o.ponPortId,
          previousRxDbm: maxRecentRx,
          currentRxDbm: -35,
          dropDbm: lossDrop,
          distanceMeters: Math.round(o.distanceKm * 1000),
          severity: 'critical',
          reason: `Sudden optical LOS (${o.offlineReason || 'Fiber Cut / Patch Cord'})`,
          detectedAt: new Date(nowMs).toLocaleTimeString(),
          acknowledged: false,
        });
      }

      rxHistoryRef.current[o.id] = [
        ...recent,
        { ts: nowMs, rx: o.rxPowerDbm, status: o.status },
      ].slice(-12);
    }

    if (newlyDetected.length > 0) {
      setFiberHealthAlerts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const uniqueNew = newlyDetected.filter((a) => !existingIds.has(a.id));
        if (uniqueNew.length === 0) return prev;
        const merged = [...uniqueNew, ...prev].slice(0, 30);
        try {
          localStorage.setItem('olt_fiber_health_alerts_v1', JSON.stringify(merged));
        } catch {
          // ignore storage errors
        }
        for (const alert of uniqueNew) {
          void saveFiberHealthAlertToFirestore(alert).catch(() => undefined);
          appendSyslog(
            'WARNING',
            'FIBER-HEALTH',
            `${alert.onuName} (${alert.ponPortId}): ${alert.reason} (${alert.previousRxDbm} → ${
              alert.currentRxDbm <= -34 ? 'LOS' : `${alert.currentRxDbm} dBm`
            }).`
          );
        }
        return merged;
      });
    }
  }, [onus, appendSyslog]);

  const handleAcknowledgeFiberAlert = useCallback(
    (alertId: string) => {
      setFiberHealthAlerts((prev) => {
        const next = prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a));
        try {
          localStorage.setItem('olt_fiber_health_alerts_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        const target = next.find((a) => a.id === alertId);
        if (target) {
          void saveFiberHealthAlertToFirestore(target).catch(() => undefined);
        }
        return next;
      });
      notify('Fiber Health Alert acknowledged.');
    },
    [notify]
  );

  // Persistent PON Warm Reboot Scheduler handlers & 30-second evaluator
  const persistWarmSchedules = useCallback((next: WarmRebootSchedule[]) => {
    setWarmRebootSchedules(next);
    try {
      localStorage.setItem('olt_warm_reboot_schedules_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleAddWarmRebootSchedule = useCallback(
    (schedule: WarmRebootSchedule) => {
      persistWarmSchedules([schedule, ...warmRebootSchedules]);
      void saveWarmRebootScheduleToFirestore(schedule).catch(() => undefined);
      appendSyslog(
        'NOTICE',
        'SCHEDULER',
        `Scheduled recurring warm reboot for ${schedule.ponPortId} at ${schedule.windowTime} (${schedule.recurrence}).`
      );
    },
    [warmRebootSchedules, persistWarmSchedules, appendSyslog]
  );

  const handleToggleWarmRebootSchedule = useCallback(
    (id: string) => {
      const next = warmRebootSchedules.map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s
      );
      persistWarmSchedules(next);
      const updated = next.find((s) => s.id === id);
      if (updated) void saveWarmRebootScheduleToFirestore(updated).catch(() => undefined);
    },
    [warmRebootSchedules, persistWarmSchedules]
  );

  const handleDeleteWarmRebootSchedule = useCallback(
    (id: string) => {
      persistWarmSchedules(warmRebootSchedules.filter((s) => s.id !== id));
      notify('Warm reboot schedule deleted.');
    },
    [warmRebootSchedules, persistWarmSchedules, notify]
  );

  const executePonWarmReboot = useCallback(
    (ponPortId: 'PON1' | 'PON2' | 'PON3' | 'PON4', onlyStuck: boolean, sourceLabel: string) => {
      const portOnus = onus.filter((o) => o.ponPortId === ponPortId);
      const targets = onlyStuck
        ? portOnus.filter(
            (o) =>
              (o.status === 'Online' && o.rxMbps === 0) ||
              o.packetLossPct > 5 ||
              !o.trafficActive ||
              o.crcErrors > 10
          )
        : portOnus.filter((o) => o.status === 'Online');

      appendSyslog(
        'NOTICE',
        'WARM-REBOOT',
        `[${sourceLabel}] Dispatched warm reboot on ${ponPortId} targeting ${targets.length} ONU(s)${
          onlyStuck ? ' (stuck-session filter active)' : ''
        }.`
      );
      notify(
        `${ponPortId} Warm Reboot সম্পন্ন: ${targets.length}টি সেশন রিফ্রেশ করা হয়েছে (${sourceLabel}).`
      );
    },
    [onus, appendSyslog, notify]
  );

  const handleRunWarmRebootNow = useCallback(
    (ponPortId: 'PON1' | 'PON2' | 'PON3' | 'PON4') => {
      executePonWarmReboot(ponPortId, false, 'Manual Run');
    },
    [executePonWarmReboot]
  );

  useEffect(() => {
    if (warmRebootSchedules.length === 0) return;
    const checkSchedules = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
        2,
        '0'
      )}`;
      const todayIso = now.toISOString().slice(0, 10);
      const dayOfWeek = now.getDay();

      let changed = false;
      const updated = warmRebootSchedules.map((sched) => {
        if (!sched.enabled) return sched;
        if (sched.lastExecutedDate === todayIso) return sched;
        if (sched.windowTime !== hhmm) return sched;
        if (sched.recurrence === 'weekly' && sched.weekdays.length > 0 && sched.weekdays[0] !== dayOfWeek) {
          return sched;
        }
        if (sched.recurrence === 'custom' && !sched.weekdays.includes(dayOfWeek)) {
          return sched;
        }
        changed = true;
        executePonWarmReboot(sched.ponPortId, sched.onlyIfStuckSessions, 'Scheduled Off-Peak');
        const nextSched: WarmRebootSchedule = {
          ...sched,
          lastExecutedAt: now.toLocaleString(),
          lastExecutedDate: todayIso,
        };
        void saveWarmRebootScheduleToFirestore(nextSched).catch(() => undefined);
        return nextSched;
      });

      if (changed) {
        persistWarmSchedules(updated);
      }
    };

    const timer = setInterval(checkSchedules, 30_000);
    return () => clearInterval(timer);
  }, [warmRebootSchedules, executePonWarmReboot, persistWarmSchedules]);

  // Stable UI callbacks to preserve React.memo across telemetry ticks
  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setShowErpHub(false);
    setMobileSidebarOpen(false);
    try {
      localStorage.setItem('olt_active_tab_v1', tab);
    } catch {
      // ignore
    }
    if (tab === 'onu') {
      setOnuFilter('All');
      setOnuPonFilter('All');
    }
    if (tab === 'deployment') {
      setDeploymentSubTab('topology');
    }
  }, []);

  const handleOpenErpHub = useCallback(() => {
    setShowErpHub(true);
    setMobileSidebarOpen(false);
  }, []);
  const handleToggleSidebarCollapse = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const handleOpenMobileSidebar = useCallback(() => setMobileSidebarOpen(true), []);
  const handleCloseMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);

  const handleToggleLivePolling = useCallback(() => setLivePolling((v) => !v), []);
  const handleToggleLang = useCallback(() => setLang((l) => (l === 'en' ? 'bn' : 'en')), []);
  const handleToggleTheme = useCallback(
    () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );
  const handleOpenRebootModal = useCallback(() => setRebootModalOpen(true), []);
  const handleOpenDriveBackup = useCallback(() => {
    setActiveTab('maintenance');
    setShowErpHub(false);
  }, []);
  const handleOpenWebLinks = useCallback(() => setWebLinksModalOpen(true), []);
  const handleOpenSyncModal = useCallback(() => setSyncModalOpen(true), []);
  const handleRequestClearAllData = useCallback(() => setClearConfirmOpen(true), []);
  const handleOpenHomeSystems = useCallback(() => {
    setActiveTab('home-systems');
    setShowErpHub(false);
  }, []);
  const handleOpenCustomers = useCallback(() => {
    setActiveTab('customers');
    setShowErpHub(false);
  }, []);
  const handleOpenDualPortals = useCallback(() => {
    setActiveTab('live-olt');
    setShowErpHub(false);
  }, []);
  const handleOpenBandwidthTab = useCallback(() => {
    setActiveTab('bandwidth');
    setShowErpHub(false);
  }, []);
  const handleOpenStatisticsThresholds = useCallback(() => {
    setActiveTab('statistics');
    setShowErpHub(false);
  }, []);
  const handleSelectPort = useCallback((portId: string) => setSelectedPortId(portId), []);
  const handleClosePortModal = useCallback(() => setSelectedPortId(null), []);
  const handleOpenPortInsights = useCallback((portId?: string) => {
    setPortInsightsPortId(portId || 'ALL');
  }, []);
  const handleToggleLegendStatus = useCallback(
    (status: PortStatus | null) => setHighlightedStatus(status),
    []
  );
  const handleNavigateToOnus = useCallback((filter?: OnuStatus | 'All' | 'Alarm') => {
    setOnuFilter(filter || 'All');
    setOnuPonFilter('All');
    setActiveTab('onu');
    setShowErpHub(false);
  }, []);
  const handleNavigateToOnuPon = useCallback((ponPortId: string) => {
    setOnuFilter('All');
    setOnuPonFilter(ponPortId);
    setActiveTab('onu');
    setShowErpHub(false);
  }, []);
  const handleNavigateToOnuConfig = useCallback((onuId: string) => {
    setOnuFilter('All');
    setOnuPonFilter('All');
    setPendingInspectOnuId(onuId);
    setActiveTab('onu');
    setShowErpHub(false);
  }, []);
  const handleConsumeInspectOnuId = useCallback(() => {
    setPendingInspectOnuId(null);
  }, []);
  const handleResolveMacMismatch = useCallback(
    (onuId: string, customerId: string) => {
      const targetOnu = onus.find((o) => o.id === onuId);
      const targetCust = customers.find((c) => c.id === customerId);
      if (!targetOnu || !targetCust) return;

      const nextCustomers = customers.map((c) => {
        if (c.id === customerId) {
          return {
            ...c,
            linkedOnuId: onuId,
            routerMac: c.routerMac || targetOnu.mac,
          };
        }
        if (c.linkedOnuId === onuId) {
          return { ...c, linkedOnuId: null };
        }
        return c;
      });

      persistCustomers(nextCustomers);
      setUnsavedChanges(true);
      appendSyslog(
        'INFO',
        'MAC-MATCH',
        `Manually linked ONU ${targetOnu.name} (SN: ${targetOnu.sn}, MAC: ${targetOnu.mac}) to billing customer ${targetCust.customerCode} (${targetCust.fullName}).`
      );
      notify(
        `ONU SN ${targetOnu.sn} সফলভাবে বিলিং কোড ${targetCust.customerCode}-এর সাথে যুক্ত হয়েছে।`
      );
    },
    [onus, customers, persistCustomers, appendSyslog, notify]
  );
  const handleAuditOnu = useCallback((onuId: string) => {
    setAuditOnuId(onuId);
    setDeploymentSubTab('audit');
    setActiveTab('deployment');
    setShowErpHub(false);
  }, []);
  const handleOpenFirstFiberAudit = useCallback(() => {
    setAuditOnuId(onus[0]?.id || null);
    setDeploymentSubTab('audit');
    setActiveTab('deployment');
    setShowErpHub(false);
  }, [onus]);
  const handleOpenTopologyMap = useCallback(() => {
    setDeploymentSubTab('topology');
    setActiveTab('deployment');
    setShowErpHub(false);
  }, []);
  const handleOpenCableRoutes = useCallback(() => {
    setDeploymentSubTab('cable-routes');
    setActiveTab('deployment');
    setShowErpHub(false);
  }, []);
  const handleOpenSplitters = useCallback(() => {
    setDeploymentSubTab('splitters');
    setActiveTab('deployment');
    setShowErpHub(false);
  }, []);
  const handleOpenCableAuditor = useCallback((onuId?: string | null) => {
    if (onuId) {
      setCableAuditorOnuId(onuId);
    }
    setActiveTab('cable-auditor');
    setShowErpHub(false);
    try {
      localStorage.setItem('olt_active_tab_v1', 'cable-auditor');
    } catch {
      // ignore
    }
  }, []);
  const handleInspectLine = useCallback((onu: OnuDevice) => setInspectedLineOnu(onu), []);

  const handleDispatchToFieldStaff = useCallback(
    async (onu: OnuDevice, customer?: CustomerProfile | null) => {
      const issueType: FieldIssueType =
        onu.status === 'LOS'
          ? 'LOS / Fiber Cut'
          : onu.status === 'Dying Gasp'
          ? 'Dying Gasp / Power'
          : onu.rxPowerDbm !== null && onu.rxPowerDbm < ponThresholds.defaultMinRxDbm
          ? 'Weak Rx Power'
          : 'High Ping / Slow Speed';
      const priority: 'critical' | 'high' | 'normal' =
        onu.status === 'LOS' || (onu.rxPowerDbm !== null && onu.rxPowerDbm < -27)
          ? 'critical'
          : 'high';
      const distM = Math.round((onu.distanceKm || 0) * 1000);
      const pingMs =
        onu.status === 'Online' && onu.active
          ? Number(Math.max(1.5, 2.2 + (distM / 1000) * 1.4).toFixed(1))
          : null;

      try {
        const resp = await fetch('/api/field/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: `${onu.ponPortId} · ${customer?.fullName || onu.name} (${issueType})`,
            issueType,
            priority,
            onuId: onu.id,
            onuMac: onu.mac,
            onuName: onu.name,
            ponPortId: onu.ponPortId,
            oltHost: onu.oltHost || systemInfo.mgmtIp,
            customerId: customer?.id || null,
            customerCode: customer?.customerCode || '',
            customerName: customer?.fullName || onu.name,
            customerPhone: customer?.phone || '',
            address: customer?.address || onu.location || 'Bhola Sadar',
            areaZone: customer?.areaZone || 'Bhola Sadar',
            tjCount: onu.tjCount || 2,
            splitterRatio: onu.splitterRatio || '1:8',
            createdBy: authSession.operatorName,
            fieldNotes: onu.offlineReason ? `OLT Cause: ${onu.offlineReason}` : '',
            beforeSnapshot: {
              capturedAt: new Date().toISOString(),
              source: 'live-cache',
              status: onu.status,
              rxPowerDbm: onu.rxPowerDbm,
              txPowerDbm: onu.txPowerDbm,
              downMbps: Number((onu.rxMbps || 0).toFixed(1)),
              upMbps: Number((onu.txMbps || 0).toFixed(1)),
              pingMs,
              packetLossPct: Number((onu.packetLossPct || 0).toFixed(1)),
              crcErrors: onu.crcErrors || 0,
              distanceMeters: distM,
              trafficActive: Boolean(onu.trafficActive),
            },
          }),
        });
        const data = await resp.json();
        if (data.ok && data.state) {
          setFieldHubState(data.state);
          if (data.task) {
            void saveFieldWorkOrderToFirestore(data.task).catch(() => undefined);
          }
          setActiveTab('field-staff');
          setShowErpHub(false);
          notify(`${customer?.fullName || onu.name}-এর কাজ ফিল্ড স্টাফ হাবে পাঠানো হয়েছে।`);
        }
      } catch {
        notify('ফিল্ড স্টাফে পাঠাতে সমস্যা হয়েছে।');
      }
    },
    [ponThresholds.defaultMinRxDbm, systemInfo.mgmtIp, authSession.operatorName, notify]
  );

  const pendingFieldTaskCount = useMemo(
    () =>
      fieldHubState.tasks.filter(
        (t) => t.status === 'pending' || t.status === 'in-progress' || t.status === 'verification-failed'
      ).length,
    [fieldHubState.tasks]
  );

  if (storeLandingActive) {
    return (
      <Suspense fallback={null}>
        <PlayStoreAppModal
          mode="landing"
          onEnterApp={() => {
            clearStoreLandingRoute();
            setStoreLandingActive(false);
          }}
        />
        <PWAInstallHelperModal />
        <SWUpdateToast />
      </Suspense>
    );
  }

  if (!authSession.unlocked) {
    return (
      <>
        {healthCheckReport?.hasDiscrepancies && !healthPromptDismissed && (
          <LocalDataHealthBanner
            report={healthCheckReport}
            recovering={recoveringLocalData}
            onRecover={handleRecoverLocalData}
            onDismiss={() => setHealthPromptDismissed(true)}
          />
        )}
        <OltLoginScreen
          systemInfo={systemInfo}
          oltPortalUrl={oltPortalUrl}
          primaryCustomerUrl={primaryCustomerUrl}
          lang={lang}
          onToggleLang={handleToggleLang}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLoginSuccess={handleLoginSuccess}
        />
        <Suspense fallback={null}>
          {storeModalOpen && (
            <PlayStoreAppModal
              mode="modal"
              onEnterApp={() => setStoreModalOpen(false)}
              onClose={() => setStoreModalOpen(false)}
            />
          )}
        </Suspense>
        <PWAInstallHelperModal />
        <SWUpdateToast />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#0D0A2A] text-slate-100 flex overflow-x-hidden">
      <ErpSidebar
        activeTab={activeTab}
        showErpHub={showErpHub}
        onSelectTab={handleSelectTab}
        onOpenErpHub={handleOpenErpHub}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        mobileOpen={mobileSidebarOpen}
        onOpenMobile={handleOpenMobileSidebar}
        onCloseMobile={handleCloseMobileSidebar}
        lang={lang}
        onToggleLang={handleToggleLang}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        hostname={systemInfo.hostname}
        mgmtIp={systemInfo.mgmtIp}
        oltPortalUrl={oltPortalUrl}
        unsavedChanges={unsavedChanges}
        onSaveConfig={handleSaveConfig}
        livePolling={livePolling}
        onToggleLivePolling={handleToggleLivePolling}
        onOpenRebootModal={handleOpenRebootModal}
        onOpenFiberAudit={handleOpenFirstFiberAudit}
        onOpenTopologyMap={handleOpenTopologyMap}
        onOpenCableRoutes={handleOpenCableRoutes}
        onOpenSplitters={handleOpenSplitters}
        onOpenDriveBackup={handleOpenDriveBackup}
        onOpenWebLinks={handleOpenWebLinks}
        primaryCustomerUrl={primaryCustomerUrl}
        operatorName={authSession.operatorName}
        fullName={authSession.fullName}
        sessionRole={authSession.role}
        onLockApp={handleLockApp}
        bandwidthAlertCount={bandwidthAlertSummary.count}
        bandwidthAlertTitle={bandwidthAlertSummary.title}
        pendingFieldTaskCount={pendingFieldTaskCount}
        pendingAuthorizationCount={discoveredOnus.length}
        autoSyncEnabled={autoSyncConfig.enabled}
        autoSyncIntervalSec={autoSyncConfig.intervalSec}
        autoSyncing={autoSyncing}
        autoSyncConfig={autoSyncConfig}
        onOpenSyncModal={handleOpenSyncModal}
        onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
        firebaseUserEmail={firebaseUserEmail}
        onSignInFirebase={handleSignInFirebase}
        onSignOutFirebase={handleSignOutFirebase}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Responsive Top Navigation Bar (Mobile, Tablet & Desktop) */}
        <header className="sticky top-0 z-30 h-14 bg-[#090D24] border-b border-[#232B59] px-3 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={handleOpenMobileSidebar}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg bg-[#121B42] border border-[#27326A] text-cyan-300 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('overview')}
              className="text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="lg:hidden">
                {showErpHub
                  ? lang === 'bn'
                    ? 'ERP সিস্টেম হাব'
                    : 'ERP Hub'
                  : getErpNavLabel(activeTab, lang)}
              </span>
              <span className="hidden lg:inline">OLT Manager</span>
            </button>
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-xs sm:text-sm font-medium text-[#B5AFDA]"
          >
            {(
              [
                { id: 'overview', en: 'Overview', bn: 'ওভারভিউ' },
                { id: 'onu', en: 'ONUs', bn: 'ONU তালিকা' },
                { id: 'customers', en: 'Customers', bn: 'কাস্টমার' },
                { id: 'sfp-telemetry', en: 'SFP Uplinks', bn: 'SFP আপলিংক' },
                { id: 'deployment', en: 'Deployment', bn: 'ডিপ্লয়মেন্ট' },
              ] as const
            ).map((item) => {
              const isActive = !showErpHub && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'border-cyan-400 text-white font-semibold'
                      : 'border-transparent hover:text-white hover:border-[#4D4488]'
                  }`}
                >
                  {lang === 'bn' ? item.bn : item.en}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleOpenSyncModal}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'সিঙ্ক OLT' : 'Sync OLT'}
            </button>
          </div>
        </header>

        {healthCheckReport?.hasDiscrepancies && !healthPromptDismissed && (
          <LocalDataHealthBanner
            report={healthCheckReport}
            recovering={recoveringLocalData}
            onRecover={handleRecoverLocalData}
            onDismiss={() => setHealthPromptDismissed(true)}
          />
        )}
        <OfflineIndicator />
        <PWAInstallHelperModal />
        <SWUpdateToast />
        {gmpQuotaExceeded && (
          <div
            role="alert"
            className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 flex items-center justify-between gap-4 text-xs sm:text-sm"
          >
            <span>
              <strong>Google Maps usage limit reached.</strong> This app is using a free demo API key. If you&apos;d like to continue using Google Maps features, you can upgrade to your own API key in Google Cloud Console (see{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-900"
              >
                Google Maps Platform setup guide
              </a>
              ).
            </span>
            <button
              type="button"
              onClick={() => setGmpQuotaExceeded(false)}
              className="text-amber-800 hover:text-amber-950 font-semibold shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 py-4 space-y-4">
          {showErpHub ? (
            <ErpOrbitalHub
              mode="launcher"
              lang={lang}
              selectedTab={activeTab}
              onSelectSystem={handleSelectTab}
              oltPortalUrl={oltPortalUrl}
              primaryCustomerUrl={primaryCustomerUrl}
              bandwidthAlertCount={bandwidthAlertSummary.count}
              pendingFieldTaskCount={pendingFieldTaskCount}
              onOpenFiberAudit={handleOpenFirstFiberAudit}
              onOpenTopologyMap={handleOpenTopologyMap}
              onOpenCableRoutes={handleOpenCableRoutes}
              onOpenSplitters={handleOpenSplitters}
              onOpenSyncModal={handleOpenSyncModal}
            />
          ) : (
            <>
              {/* Hardware Chassis Panel on Overview */}
              {activeTab === 'overview' && (
          <OltChassis
            ports={ports}
            onus={onus}
            systemInfo={chassisSystemInfo}
            thresholds={ponThresholds}
            selectedPortId={selectedPortId}
            onSelectPort={handleSelectPort}
            onInspectOnu={handleInspectLine}
            highlightedStatus={highlightedStatus}
            onToggleLegendStatus={handleToggleLegendStatus}
            hasActiveAlarms={alarms.length > 0}
            onOpenStatisticsThresholds={handleOpenStatisticsThresholds}
            onOpenPortInsights={handleOpenPortInsights}
          />
        )}

        {activeTab === 'overview' && (
          <OverviewView
            systemInfo={systemInfo}
            ports={ports}
            onus={onus}
            customers={customers}
            billingSummary={billingSummary}
            primaryCustomerUrl={primaryCustomerUrl}
            thresholds={ponThresholds}
            alarms={alarms}
            fiberHealthAlerts={fiberHealthAlerts}
            trafficSeries={trafficSeries}
            alarmTrend={alarmTrend}
            lang={lang}
            onNavigateToOnus={handleNavigateToOnus}
            onSelectPort={handleSelectPort}
            onOpenThresholdSettings={handleOpenStatisticsThresholds}
            onAcknowledgeAlarm={handleAcknowledgeAlarm}
            onClearAlarm={handleClearAlarm}
            onAcknowledgeFiberAlert={handleAcknowledgeFiberAlert}
            onSaveSpeedTestResult={handleSaveSpeedTestResult}
            onUpdateCustomerSpeedLink={handleUpdateCustomerSpeedLink}
            onAuditOnu={handleAuditOnu}
            onInspectLine={handleInspectLine}
            onOpenHomeSystems={handleOpenHomeSystems}
            onOpenCustomers={handleOpenCustomers}
            onOpenSyncModal={handleOpenSyncModal}
            onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
            onOpenDualPortals={handleOpenDualPortals}
            onRequestClearAllData={handleRequestClearAllData}
            onAutoImportCustomersFromOnus={handleAutoImportCustomersFromOnus}
            onOpenBandwidthTab={handleOpenBandwidthTab}
            onOpenSfpTelemetryTab={() => handleSelectTab('sfp-telemetry')}
            onOpenPortInsights={handleOpenPortInsights}
            oltPortalUrl={oltPortalUrl}
            autoSyncStatus={autoSyncStatus}
            isDemoDataset={datasetState === 'demo'}
          />
        )}

        <Suspense
          fallback={
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-8 text-center text-xs font-mono text-[#9E97C8]">
              Loading module...
            </div>
          }
        >
          {activeTab === 'my-dashboard' && (
            <PersonalWorkDashboardView
              lang={lang}
              theme={theme}
              session={authSession}
              onUpdateSessionProfile={handleUpdateSessionProfile}
              fieldHubState={fieldHubState}
              onus={onus}
              customers={customers}
              onNavigateTab={handleSelectTab}
              onNotify={notify}
            />
          )}

          {activeTab === 'bandwidth' && (
            <BandwidthView
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              ponHistory={ponTrafficHistory}
              thresholds={ponThresholds}
              oltPortalUrl={oltPortalUrl}
              onSelectPort={handleSelectPort}
              onOpenThresholdSettings={handleOpenStatisticsThresholds}
              onNavigateToOnuPon={handleNavigateToOnuPon}
              onOpenPortInsights={handleOpenPortInsights}
            />
          )}

          {activeTab === 'sfp-telemetry' && (
            <SfpTelemetryDashboardView
              ports={ports}
              onus={onus}
              ponHistory={ponTrafficHistory}
              thresholds={ponThresholds}
              livePolling={livePolling}
              oltPortalUrl={oltPortalUrl}
              onToggleLivePolling={() => setLivePolling((p) => !p)}
              onUpdatePort={handleUpdatePort}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onOpenPortInsights={handleOpenPortInsights}
            />
          )}

          {activeTab === 'home-systems' && (
            <HomeSystemsView
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              customers={customers}
              snapshots={hardwareSnapshots}
              onAddSnapshot={handleAddHardwareSnapshot}
              onDeleteSnapshot={handleDeleteHardwareSnapshot}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onNavigateTab={handleSelectTab}
              onOpenSyncModal={handleOpenSyncModal}
              primaryCustomerUrl={primaryCustomerUrl}
              onOpenWebLinks={handleOpenWebLinks}
            />
          )}

          {activeTab === 'customers' && (
            <CustomerManagementView
              systemInfo={systemInfo}
              ports={ports}
              customers={customers}
              onus={onus}
              primaryCustomerUrl={primaryCustomerUrl}
              billingSummary={billingSummary}
              autoSyncEnabled={autoSyncConfig.enabled}
              autoSyncIntervalSec={autoSyncConfig.intervalSec}
              autoSyncing={autoSyncing}
              lastSyncedAt={autoSyncConfig.lastSyncedAt}
              onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onAutoImportFromOnus={handleAutoImportCustomersFromOnus}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onOpenWebLinks={handleOpenWebLinks}
              onOpenSyncModal={handleOpenSyncModal}
              onOpenDualPortals={handleOpenDualPortals}
              onRequestClearAllData={handleRequestClearAllData}
              onSaveSpeedTestResult={handleSaveSpeedTestResult}
              onUpdateCustomerSpeedLink={handleUpdateCustomerSpeedLink}
              fieldWorkOrders={fieldHubState.tasks}
              initialSpeedTestCustomerCode={deepLinkSpeedCustomerCode}
              onConsumeSpeedTestDeepLink={() => setDeepLinkSpeedCustomerCode(null)}
              firebaseUserEmail={firebaseUserEmail}
              onSignInFirebase={handleSignInFirebase}
              onReconcileCustomerLinks={handleReconcileCustomerLinks}
            />
          )}

          {activeTab === 'field-staff' && (
            <FieldStaffView
              lang={lang}
              sessionRole={authSession.role}
              operatorName={authSession.operatorName}
              currentStaffId={authSession.staffId}
              currentStaffPhone={authSession.staffPhone}
              sseConnected={fieldSseConnected}
              fieldHubState={fieldHubState}
              onUpdateFieldHubState={setFieldHubState}
              onSyncStaffToCloud={(member: FieldStaffMember) => {
                void syncFieldStaffMemberToFirestore(member).catch(() => undefined);
              }}
              onSyncOrderToCloud={(order: FieldWorkOrder) => {
                void saveFieldWorkOrderToFirestore(order).catch(() => undefined);
              }}
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              customers={customers}
              thresholds={ponThresholds}
              autoSyncing={autoSyncing}
              onTriggerOltSync={() => setManualSyncTick((t) => t + 1)}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onUpdateCustomer={handleUpdateCustomer}
              onNotify={notify}
            />
          )}

          {activeTab === 'mac-matching' && (
            <MacMatchingView
              onus={onus}
              customers={customers}
              autoSyncConfig={autoSyncConfig}
              autoSyncing={autoSyncing}
              onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
              onResolveMismatch={handleResolveMacMismatch}
              onInspectLine={handleInspectLine}
              onOpenSyncModal={handleOpenSyncModal}
            />
          )}

          {activeTab === 'deployment' && (
            <DeploymentView
              key={`${deploymentSubTab}-${auditOnuId || 'none'}`}
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              customers={customers}
              discoveredOnus={discoveredOnus}
              vlans={vlans}
              fiberSplitters={fiberSplitters}
              initialSubTab={deploymentSubTab}
              preselectedAuditOnuId={auditOnuId}
              snmpScannerConfig={snmpScannerConfig}
              snmpScannerStatus={snmpScannerStatus}
              snmpScanning={snmpScanning}
              onUpdateSnmpScannerConfig={handleUpdateSnmpScannerConfig}
              onTriggerSnmpScan={handleTriggerSnmpScan}
              onDismissPendingOnu={handleDismissPendingOnu}
              onClearDismissedPendingMacs={handleClearDismissedPendingMacs}
              onAddSplitter={handleAddSplitter}
              onUpdateSplitter={handleUpdateSplitter}
              onDeleteSplitter={handleDeleteSplitter}
              onAutoGenerateSplitters={handleAutoGenerateSplitters}
              onAssignOnuToSplitter={handleAssignOnuToSplitter}
              onUnassignOnuFromSplitter={handleUnassignOnuFromSplitter}
              onReconcileCustomerLinks={handleReconcileCustomerLinks}
              onAuthorizeOnu={handleAuthorizeOnu}
              onScanPonPorts={handleScanPonPorts}
              onUpdateOnu={handleUpdateOnu}
              onChangePonCableCores={handleChangePonCableCores}
              onApplyAllPonCableCores={handleApplyAllPonCableCores}
              onInspectLine={handleInspectLine}
              onOpenCableAuditor={handleOpenCableAuditor}
            />
          )}

          {activeTab === 'cable-auditor' && (
            <OpticalCableAuditorView
              lang={lang}
              ports={ports}
              onus={onus}
              customers={customers}
              thresholds={ponThresholds}
              operatorName={authSession.operatorName}
              preselectedOnuId={cableAuditorOnuId}
              onConsumePreselectedOnu={() => setCableAuditorOnuId(null)}
              onChangePonCableCores={handleChangePonCableCores}
              onInspectLine={handleInspectLine}
              onDispatchToFieldStaff={handleDispatchToFieldStaff}
              onOpenRouteDirectory={handleOpenCableRoutes}
              onNotify={notify}
            />
          )}

          {activeTab === 'onu' && (
            <OnuView
              key={`${onuFilter}-${onuPonFilter}`}
              onus={onus}
              ponPorts={ports}
              customers={customers}
              vlans={vlans}
              thresholds={ponThresholds}
              initialFilter={onuFilter}
              initialPonFilter={onuPonFilter}
              initialInspectOnuId={pendingInspectOnuId}
              onConsumeInspectOnuId={handleConsumeInspectOnuId}
              onRebootOnu={handleRebootOnu}
              onDeleteOnu={handleDeleteOnu}
              onBatchRebootOnus={handleBatchRebootOnus}
              onBatchDeleteOnus={handleBatchDeleteOnus}
              onBatchMigrateVlan={handleBatchMigrateVlan}
              onBatchMoveOnus={handleBatchMoveOnus}
              onBatchRenameOnus={handleBatchRenameOnus}
              onUpdateOnu={handleUpdateOnu}
              onOpenFiberAudit={handleAuditOnu}
              onInspectLine={handleInspectLine}
              onOpenSyncModal={handleOpenSyncModal}
            />
          )}

          {activeTab === 'configuration' && (
            <ConfigurationView
              ports={ports}
              vlans={vlans}
              dbaProfiles={dbaProfiles}
              onus={onus}
              onCreateVlan={handleCreateVlan}
              onDeleteVlan={handleDeleteVlan}
              onToggleVlanPort={handleToggleVlanPort}
              onCreateDbaProfile={handleCreateDbaProfile}
              onBatchMigrateVlan={handleBatchMigrateVlan}
              onNavigateToOnuConfig={handleNavigateToOnuConfig}
              onNotify={notify}
            />
          )}

          {activeTab === 'statistics' && (
            <StatisticsView
              ports={ports}
              onus={onus}
              customers={customers}
              billingSummary={billingSummary}
              ponHistory={ponTrafficHistory}
              thresholds={ponThresholds}
              onUpdateThresholds={handleUpdatePonThresholds}
              onResetCounters={handleResetCounters}
            />
          )}

          {activeTab === 'maintenance' && (
            <MaintenanceView
              systemInfo={systemInfo}
              syslogs={syslogs}
              oltPortalUrl={oltPortalUrl}
              currentSnapshot={currentSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onNotify={notify}
              onSaveConfig={handleSaveConfig}
              onExportBackup={handleExportBackup}
              onOpenRebootModal={() => setRebootModalOpen(true)}
              onUpdateHostname={(hostname) => {
                setSystemInfo((s) => ({ ...s, hostname }));
                setUnsavedChanges(true);
                notify(`System hostname updated to ${hostname}.`);
              }}
              onUpdateOltPortalUrl={(url) => {
                setOltPortalUrl(url);
                try {
                  localStorage.setItem('olt_portal_url', url);
                } catch {
                  // ignore storage errors
                }
                notify('OLT Login URL saved.');
              }}
              onLockApp={handleLockApp}
              warmRebootSchedules={warmRebootSchedules}
              onAddWarmRebootSchedule={handleAddWarmRebootSchedule}
              onToggleWarmRebootSchedule={handleToggleWarmRebootSchedule}
              onDeleteWarmRebootSchedule={handleDeleteWarmRebootSchedule}
              onRunWarmRebootNow={handleRunWarmRebootNow}
            />
          )}

          {activeTab === 'live-olt' && (
            <LiveOltPortalView
              oltPortalUrl={oltPortalUrl}
              primaryCustomerUrl={primaryCustomerUrl}
              ports={ports}
              onus={onus}
              customers={customers}
              autoSyncConfig={autoSyncConfig}
              autoSyncing={autoSyncing}
              onUpdateAutoSyncConfig={handleUpdateAutoSyncConfig}
              onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
              onUpdateOltPortalUrl={(url) => {
                setOltPortalUrl(url);
                try {
                  localStorage.setItem('olt_portal_url', url);
                } catch {
                  // ignore storage errors
                }
                notify(`Connected OLT URL updated to ${url}`);
              }}
              onUpdatePrimaryCustomerUrl={(url) => {
                setPrimaryCustomerUrl(url);
                try {
                  localStorage.setItem('olt_primary_customer_url_v1', url);
                } catch {
                  // ignore storage errors
                }
                notify(`Customers Web URL updated to ${url}`);
              }}
              onAddLiveOnuReading={(entry) => {
                const nextIndex = Math.max(0, ...onus.map((o) => o.onuIndex)) + 1;
                const isLos = entry.rxPowerDbm < -27;
                const newOnu: OnuDevice = {
                  id: `onu-${Date.now()}`,
                  ponPortId: entry.ponPortId,
                  onuIndex: nextIndex,
                  name: entry.name,
                  model: 'FD511G-X',
                  mac: `E0:67:B3:${Math.floor(10 + Math.random() * 89)}:${nextIndex
                    .toString(16)
                    .padStart(2, '0')
                    .toUpperCase()}:01`,
                  sn: `CDTC${Date.now().toString().slice(-6)}`,
                  ip: `192.168.81.${140 + nextIndex}`,
                  status: isLos ? 'LOS' : 'Online',
                  active: !isLos,
                  hasAlarm: isLos,
                  rxPowerDbm: entry.rxPowerDbm,
                  txPowerDbm: entry.txPowerDbm,
                  oltRxPowerDbm: Number((entry.rxPowerDbm - 1.5).toFixed(2)),
                  distanceKm: Number((entry.cableLengthMeters / 1000).toFixed(3)),
                  uptime: '0d 00h 01m',
                  temperatureC: 43.0,
                  vlanId: 201,
                  lineProfile: 'LP-FTTH-100M',
                  downLimitMbps: 100,
                  upLimitMbps: 50,
                  rxMbps: isLos ? 0 : 12.5,
                  txMbps: isLos ? 0 : 4.2,
                  trafficActive: !isLos,
                  packetLossPct: isLos ? 100 : 0,
                  crcErrors: 0,
                  splitterRatio: '1:8',
                  tjCount: 2,
                  lanPorts: [{ port: 1, link: 'Up', speed: '1000M' }],
                  lastSeen: new Date().toISOString().slice(0, 19).replace('T', ' '),
                  location: 'Live OLT Entry',
                };
                persistOnus([newOnu, ...onus]);
                notify(`${entry.name} (${entry.cableLengthMeters} m · ${entry.rxPowerDbm} dBm) যুক্ত হয়েছে।`);
              }}
              onOpenFiberAudit={(onuId) => {
                setAuditOnuId(onuId);
                setDeploymentSubTab('audit');
                setActiveTab('deployment');
                setShowErpHub(false);
              }}
              onInspectLine={(onu) => setInspectedLineOnu(onu)}
              onOpenSyncModal={() => setSyncModalOpen(true)}
              onRequestClearAllData={() => setClearConfirmOpen(true)}
            />
          )}
        </Suspense>
            </>
          )}
        </main>

        {/* Responsive Application Footer */}
        <footer className="mt-auto border-t border-[#232B59] bg-[#090D24] px-4 sm:px-6 py-5">
          <div className="max-w-[1440px] mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-[#9E97C8]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-white">OLT Manager</span>
              <span aria-hidden="true">·</span>
              <span>
                © {new Date().getFullYear()} {systemInfo.hostname || 'Network Management Console'}
              </span>
            </div>

            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center gap-x-5 gap-y-2"
            >
              <button
                type="button"
                onClick={() => handleSelectTab('overview')}
                className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                {lang === 'bn' ? 'ওভারভিউ' : 'Overview'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('onu')}
                className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                {lang === 'bn' ? 'ONU ডিভাইস' : 'ONU Devices'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('deployment')}
                className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                {lang === 'bn' ? 'ডিপ্লয়মেন্ট' : 'Deployment'}
              </button>
              <button
                type="button"
                onClick={() => handleOpenPortInsights()}
                className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                {lang === 'bn' ? 'পোর্ট ইনসাইটস' : 'Port Insights'}
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('maintenance')}
                className="hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                {lang === 'bn' ? 'মেইনটেন্যান্স' : 'Maintenance'}
              </button>
            </nav>
          </div>
        </footer>
      </div>

      <Suspense fallback={null}>
        {/* Port Inspector Modal */}
        {selectedPort && (
          <PortInspectorModal
            port={selectedPort}
            connectedOnus={selectedPortConnectedOnus}
            onClose={handleClosePortModal}
            onUpdatePort={handleUpdatePort}
            onNavigateToOnu={handleNavigateToOnuPon}
            onOpenPortInsights={handleOpenPortInsights}
          />
        )}

        {/* OLT Uplink Port Insights Modal */}
        {portInsightsPortId !== null && (
          <PortInsightsModal
            ports={ports}
            ponHistory={ponTrafficHistory}
            oltPortalUrl={oltPortalUrl}
            initialPortId={portInsightsPortId === 'ALL' ? null : portInsightsPortId}
            onClose={() => setPortInsightsPortId(null)}
            onUpdatePort={handleUpdatePort}
          />
        )}

        {/* Line Problem, TJ Power & Splitter Power Inspector Modal */}
        {inspectedLineOnu && (
          <LinePowerFaultModal
            onu={inspectedLineOnu}
            ponPort={inspectedLinePort}
            customer={inspectedLineCustomer}
            primaryCustomerUrl={primaryCustomerUrl}
            onClose={() => setInspectedLineOnu(null)}
            onOpenFullAudit={handleAuditOnu}
            onUpdateOnu={handleUpdateOnu}
            onDispatchToFieldStaff={handleDispatchToFieldStaff}
          />
        )}

        {/* App Link & Customer Web Links Manager Modal */}
        {webLinksModalOpen && (
          <CustomerWebLinksModal
            primaryCustomerUrl={primaryCustomerUrl}
            customerLinks={customerLinks}
            onus={onus}
            onUpdatePrimaryCustomerUrl={(url) => {
              setPrimaryCustomerUrl(url);
              try {
                localStorage.setItem('olt_primary_customer_url_v1', url);
              } catch {
                // ignore storage errors
              }
              notify('Customers Web Link আপডেট করা হয়েছে।');
            }}
            onAddCustomerLink={(link) => {
              persistCustomerLinks([link, ...customerLinks]);
              notify(`${link.label} যুক্ত করা হয়েছে।`);
            }}
            onDeleteCustomerLink={(id) => {
              persistCustomerLinks(customerLinks.filter((l) => l.id !== id));
              notify('Customer link সরানো হয়েছে।');
            }}
            onUpdateOnuWebUrl={(onuId, url) => {
              handleUpdateOnu(onuId, { customerWebUrl: url });
            }}
            onClose={() => setWebLinksModalOpen(false)}
          />
        )}

        {/* Unified OLT + Billing Sync Modal */}
        {syncModalOpen && (
          <UnifiedOltBillingSyncModal
            oltPortalUrl={oltPortalUrl}
            primaryCustomerUrl={primaryCustomerUrl}
            currentOnus={onus}
            currentCustomers={customers}
            isDemoDataset={datasetState === 'demo'}
            autoSyncConfig={autoSyncConfig}
            onUpdateAutoSyncConfig={handleUpdateAutoSyncConfig}
            onRequestClearAllData={() => setClearConfirmOpen(true)}
            onApplyUnifiedSync={handleApplyUnifiedSync}
            onClose={() => setSyncModalOpen(false)}
          />
        )}

        {/* Play Store-Style Published App Listing Modal */}
        {storeModalOpen && (
          <PlayStoreAppModal
            mode="modal"
            onEnterApp={() => setStoreModalOpen(false)}
            onClose={() => setStoreModalOpen(false)}
          />
        )}
      </Suspense>

      {/* Clear All Previous Data Confirmation Modal */}
      {clearConfirmOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-[#181242] border border-rose-500/45 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>আগের সব OLT ও কাস্টমার তথ্য মুছে ফেলবেন?</span>
              </div>
              <button
                type="button"
                onClick={() => setClearConfirmOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#C4BEE8] leading-relaxed">
              এটি ক্লিক করলে আগের সব স্যাম্পল/পুরনো <strong>{onus.length}টি ONU</strong>,{' '}
              <strong>{customers.length} জন কাস্টমার</strong> এবং পুরনো অ্যালার্ম মুছে ০ হয়ে যাবে। এরপর আপনি{' '}
              <strong>OLT + Web</strong> বা <strong>Sync OLT + Billing</strong> দিয়ে আপনার আসল ডেটা একসাথে দেখতে পারবেন।
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setClearConfirmOpen(false)}
                className="px-3.5 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearAllPreviousData}
                className="px-4 py-2 rounded-lg font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
              >
                হ্যাঁ, আগের সব তথ্য মুছে দিন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OLT Reboot Confirmation Modal */}
      {rebootModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-[#181242] border border-[#332A73] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>Reboot {systemInfo.model} Chassis?</span>
              </div>
              {rebootingProgress === null && (
                <button
                  type="button"
                  onClick={() => setRebootModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {rebootingProgress !== null ? (
              <div className="space-y-2 py-2">
                <div className="flex justify-between text-xs font-mono text-slate-200">
                  <span>Restarting OLT control plane & PON ports...</span>
                  <span>{rebootingProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#110C2E] overflow-hidden">
                  <div
                    className="h-full bg-violet-500 transition-all duration-300"
                    style={{ width: `${rebootingProgress}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs text-[#C4BEE8] leading-relaxed">
                  All active PON subscriber sessions will temporarily disconnect during the warm
                  restart. Unsaved running changes should be written to flash first.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRebootModalOpen(false)}
                    className="px-3.5 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReboot}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                  >
                    Confirm Reboot
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl bg-[#1E1752] border border-violet-400/40 px-4 py-2.5 shadow-2xl text-xs text-white">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
