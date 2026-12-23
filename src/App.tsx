import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { inferPonTechnology } from './utils/ponTechUtils';
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  Home,
  LayoutGrid,
  Lock,
  Mail,
  MapPin,
  Menu,
  Moon,
  Pause,
  Pencil,
  Phone,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { BottomQuickSearchBar } from './components/BottomQuickSearchBar';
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
  CompanyProfileSettings,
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
  PortalPermissionKey,
  PortStatus,
  SnmpScannerConfig,
  SnmpScannerStatus,
  SpeedTestResult,
  SyslogEntry,
  TeamMemberProfile,
  TrafficPoint,
  UserAccountProfile,
  VlanEntry,
  WarmRebootSchedule,
} from './types/olt';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, formatFirebaseAuthError } from './lib/firebase';
import {
  bindSafeNetworkSync,
  cancelActiveSync,
  isAbortLikeError,
  runSafeSync,
} from './lib/safeSync';
import { safeSyncData } from './utils/safeApiFetch';
import {
  clearPendingServerResync,
  executeChunkedRestoreStrategy,
  hasPendingServerResync,
  isInvalidOrPageNotFoundResponse,
} from './utils/storageIntegrityCheck';
import {
  loadCompanyProfileFromFirestore,
  loadTeamProfilesFromFirestore,
  loadWorkspaceSnapshotClientFromFirestore,
  saveCompanyProfileToFirestore,
  saveFiberHealthAlertToFirestore,
  saveFieldWorkOrderToFirestore,
  savePowerLossDailyReportToFirestore,
  saveSpeedTestResultToFirestore,
  saveTeamProfilesToFirestore,
  saveWarmRebootScheduleToFirestore,
  saveWorkspaceChunksClientToFirestore,
  saveWorkspaceSnapshotClientToFirestore,
  signInFirebaseOperator,
  signOutFirebaseOperator,
  syncCustomersToFirestore,
  syncFieldStaffMemberToFirestore,
} from './lib/firebaseSyncService';
import { DEFAULT_WHATSAPP_GROUP_URL } from './utils/whatsappReport';
import {
  DEFAULT_OLT_SMS_ALERT_CONFIG,
  DEFAULT_OLT_SMS_GATEWAY_INFO,
  fetchOltSmsAlertState,
  OltSmsAlertConfig,
  OltSmsGatewayPublicInfo,
  triggerOltSmsAlert,
  updateOltSmsAlertConfig,
} from './utils/oltSmsAlerts';
import { ErpOrbitalHub } from './components/ErpOrbitalHub';
import type { PortalSectionKey } from './components/SynchronizedPortalsMatrix';
import { AuthSidebarPanel, ErpSidebar } from './components/ErpSidebar';
import {
  OfflineIndicator,
  PWAInstallHelperModal,
  SWUpdateToast,
} from './components/PWAInstallButton';
import { recordAppDiagnosticLog } from './utils/storageIntegrityCheck';
const OltChassis = lazyWithRetry(() =>
  import('./components/OltChassis').then((m) => ({ default: m.OltChassis }))
);
const OverviewView = lazyWithRetry(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
import { UplinkSfpBar } from './components/UplinkSfpBar';
import {
  isUplinkPort,
  loadUplinkConfigs,
  parseUplinkRatedSpeedMbps,
  saveUplinkConfig,
} from './utils/uplinkTelemetry';
import type { OltBackupPayload } from './components/GoogleDriveBackupCard';
const DeploymentView = lazyWithRetry(() =>
  import('./components/DeploymentView').then((m) => ({ default: m.DeploymentView }))
);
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
const PowerLossSyncPortalView = lazyWithRetry(() =>
  import('./components/PowerLossSyncPortalView').then((m) => ({
    default: m.PowerLossSyncPortalView,
  }))
);
const AiIntelligenceView = lazyWithRetry(() =>
  import('./components/AiIntelligenceView').then((m) => ({
    default: m.AiIntelligenceView,
  }))
);
const PortInspectorModal = lazyWithRetry(() =>
  import('./components/PortInspectorModal').then((m) => ({ default: m.PortInspectorModal }))
);
const OpticalHealthDiagnosticModal = lazyWithRetry(() =>
  import('./components/OpticalHealthDiagnosticModal').then((m) => ({
    default: m.OpticalHealthDiagnosticModal,
  }))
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
const ProfileSettingsModal = lazyWithRetry(() =>
  import('./components/ProfileSettingsModal').then((m) => ({
    default: m.ProfileSettingsModal,
  }))
);
import {
  canProfileAccessPortal,
  canProfileAccessTab,
  fetchOrgStateFromServer,
  loadActiveProfileId,
  loadCompanySettings,
  loadTeamProfiles,
  saveActiveProfileId,
  saveCompanySettings,
  saveOrgStateToServer,
  saveTeamProfiles,
} from './utils/orgProfileStore';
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

const SIXTY_MIN_MS = 60 * 60 * 1000;

function isFiberSfpPort(p: OltPort): boolean {
  return (
    p.media === 'Fiber' ||
    p.group === 'PON' ||
    p.group === 'GE_SFP' ||
    p.group === 'XGE'
  );
}

function appendAndTrim60MinHistory(
  prev: PonBandwidthSample[],
  nextPt: PonBandwidthSample
): PonBandwidthSample[] {
  const cutoff = (nextPt.timestampMs ?? Date.now()) - SIXTY_MIN_MS;
  const filtered = prev.filter((item) => (item.timestampMs ?? cutoff) >= cutoff);
  return [...filtered.slice(-1079), nextPt];
}

const SYSLOG_CIRCULAR_BUFFER_CAPACITY = 500;

interface SyslogCircularBuffer {
  capacity: number;
  slots: Array<SyslogEntry | undefined>;
  writeIndex: number;
  size: number;
  sequence: number;
}

function createSyslogCircularBuffer(
  initialEntries: SyslogEntry[],
  capacity = SYSLOG_CIRCULAR_BUFFER_CAPACITY
): SyslogCircularBuffer {
  const safeCapacity = Math.max(1, capacity);
  const slots = new Array<SyslogEntry | undefined>(safeCapacity);
  const capped = initialEntries.slice(0, safeCapacity);
  // Seed oldest-to-newest so wrap-around always overwrites the oldest entry
  const chronological = [...capped].reverse();
  let writeIndex = 0;
  for (const entry of chronological) {
    slots[writeIndex] = entry;
    writeIndex = (writeIndex + 1) % safeCapacity;
  }
  return {
    capacity: safeCapacity,
    slots,
    writeIndex,
    size: chronological.length,
    sequence: chronological.length,
  };
}

function pushSyslogCircularBuffer(
  prev: SyslogCircularBuffer,
  entryWithoutId: Omit<SyslogEntry, 'id'>
): SyslogCircularBuffer {
  const nextSeq = prev.sequence + 1;
  const nextSlots = prev.slots.slice();
  nextSlots[prev.writeIndex] = {
    id: `log-${Date.now()}-${nextSeq}`,
    ...entryWithoutId,
  };
  return {
    capacity: prev.capacity,
    slots: nextSlots,
    writeIndex: (prev.writeIndex + 1) % prev.capacity,
    size: Math.min(prev.size + 1, prev.capacity),
    sequence: nextSeq,
  };
}

function readSyslogsNewestFirst(ring: SyslogCircularBuffer): SyslogEntry[] {
  const result: SyslogEntry[] = [];
  for (let i = 0; i < ring.size; i += 1) {
    const idx = (ring.writeIndex - 1 - i + ring.capacity) % ring.capacity;
    const entry = ring.slots[idx];
    if (entry) result.push(entry);
  }
  return result;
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
      const ponPortOnus =
        p.group === 'PON' ? onusList.filter((o) => o.ponPortId === p.id) : [];
      const ponOnuRxVals = ponPortOnus
        .map((o) => o.rxPowerDbm)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const ponAvgOnuRx =
        ponOnuRxVals.length > 0
          ? ponOnuRxVals.reduce((s, v) => s + v, 0) / ponOnuRxVals.length
          : null;
      const ponAvgDistKm =
        ponPortOnus.length > 0
          ? ponPortOnus.reduce((s, o) => s + (o.distanceKm || 0), 0) / ponPortOnus.length
          : 0.5;
      const fallbackPonTx =
        p.group === 'PON' && p.status === 'Up' && ponPortOnus.length > 0
          ? ponAvgOnuRx !== null
            ? Number(Math.min(6.5, Math.max(3.2, ponAvgOnuRx + 23.6 + ponAvgDistKm * 0.35)).toFixed(2))
            : 5.0
          : null;
      const baseTxPower =
        p.txPowerDbm !== null && Number.isFinite(p.txPowerDbm) ? p.txPowerDbm : fallbackPonTx;
      const baseRxPower =
        p.rxPowerDbm !== null && Number.isFinite(p.rxPowerDbm)
          ? p.rxPowerDbm
          : p.group === 'PON' && p.status === 'Up'
          ? ponAvgOnuRx
          : null;

      const delta = perSfpDelta?.[p.id];
      const txPowerDbm =
        baseTxPower !== null
          ? Number((baseTxPower + (p.status === 'Up' ? delta?.txDelta ?? 0 : 0)).toFixed(2))
          : null;
      const rxPowerDbm =
        baseRxPower !== null
          ? Number((baseRxPower + (p.status === 'Up' ? delta?.rxDelta ?? 0 : 0)).toFixed(2))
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

  // Aggregate bidirectional traffic per VLAN ID from active ONUs (scaled proportionally to PON port counters)
  const perVlan: Record<number, { downMbps: number; upMbps: number; totalMbps: number }> = {};
  for (const p of portsList) {
    if (p.group !== 'PON' || p.status !== 'Up') continue;
    const ponPt = perPon[p.id];
    if (!ponPt) continue;
    const pOnus = onusList.filter(
      (o) => o.ponPortId === p.id && o.status === 'Online' && o.active
    );
    if (pOnus.length === 0) continue;

    const vlanBuckets = new Map<number, { rawDown: number; rawUp: number; count: number }>();
    let sumRawDown = 0;
    let sumRawUp = 0;
    for (const o of pOnus) {
      const vid = Number.isFinite(o.vlanId) && o.vlanId > 0 ? Math.round(o.vlanId) : 201;
      const cur = vlanBuckets.get(vid) || { rawDown: 0, rawUp: 0, count: 0 };
      const rDown = Math.max(0, o.rxMbps || 0);
      const rUp = Math.max(0, o.txMbps || 0);
      cur.rawDown += rDown;
      cur.rawUp += rUp;
      cur.count += 1;
      sumRawDown += rDown;
      sumRawUp += rUp;
      vlanBuckets.set(vid, cur);
    }

    for (const [vid, bucket] of vlanBuckets.entries()) {
      const downShare =
        sumRawDown > 0 ? bucket.rawDown / sumRawDown : bucket.count / pOnus.length;
      const upShare =
        sumRawUp > 0 ? bucket.rawUp / sumRawUp : bucket.count / pOnus.length;
      const addDown = ponPt.downMbps * downShare;
      const addUp = ponPt.upMbps * upShare;
      const existing = perVlan[vid] || { downMbps: 0, upMbps: 0, totalMbps: 0 };
      const nextDown = Number((existing.downMbps + addDown).toFixed(1));
      const nextUp = Number((existing.upMbps + addUp).toFixed(1));
      perVlan[vid] = {
        downMbps: nextDown,
        upMbps: nextUp,
        totalMbps: Number((nextDown + nextUp).toFixed(1)),
      };
    }
  }

  return { time, timestampMs: tsMs, perPon, perSfp, perVlan };
}

function buildInitialPonHistory(
  portsList: OltPort[],
  onusList: OnuDevice[]
): PonBandwidthSample[] {
  const samples: PonBandwidthSample[] = [];
  const nowMs = Date.now();
  const totalPoints = 120; // 120 points × 30s = 60-minute rolling baseline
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
  const [companySettings, setCompanySettings] = useState<CompanyProfileSettings>(() =>
    loadCompanySettings()
  );
  const [teamProfiles, setTeamProfiles] = useState<TeamMemberProfile[]>(() =>
    loadTeamProfiles()
  );
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    loadActiveProfileId()
  );
  const [profileSettingsOpen, setProfileSettingsOpen] = useState<boolean>(false);
  const [profileSettingsInitialTab, setProfileSettingsInitialTab] = useState<
    'my-profile' | 'company-info' | 'role-access' | 'switch-account'
  >('my-profile');

  const activeProfile = useMemo<TeamMemberProfile>(() => {
    const byId = teamProfiles.find((p) => p.id === activeProfileId);
    if (byId) return byId;
    if (authSession.role === 'staff') {
      return teamProfiles.find((p) => p.role === 'staff') || teamProfiles[0];
    }
    if (authSession.role === 'member') {
      return teamProfiles.find((p) => p.role === 'share_partner') || teamProfiles[0];
    }
    return teamProfiles.find((p) => p.role === 'admin') || teamProfiles[0];
  }, [teamProfiles, activeProfileId, authSession.role]);

  const isAdminProfile =
    activeProfile.role === 'admin' && authSession.role === 'admin';
  const isReadOnlyProfile = !isAdminProfile || !activeProfile.canEditPortals;
  const canViewFinancials = isAdminProfile
    ? true
    : Boolean(activeProfile.canViewFinancials);
  const isReadOnlyRef = useRef<boolean>(isReadOnlyProfile);
  isReadOnlyRef.current = isReadOnlyProfile;
  const activeProfileRef = useRef<TeamMemberProfile>(activeProfile);
  activeProfileRef.current = activeProfile;

  useEffect(() => {
    let active = true;
    void fetchOrgStateFromServer().then((srv) => {
      if (!active || !srv) return;
      if (srv.company) {
        setCompanySettings(srv.company);
        saveCompanySettings(srv.company);
      }
      if (srv.profiles && srv.profiles.length > 0) {
        setTeamProfiles(srv.profiles);
        saveTeamProfiles(srv.profiles);
      }
    });
    return () => {
      active = false;
    };
  }, []);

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
        'power-loss-portal',
        'onu',
        'configuration',
        'statistics',
        'maintenance',
        'ai-intelligence',
        'live-olt',
      ];
      if (savedTab && validTabs.includes(savedTab)) return savedTab;
      if (initialAuth.unlocked && initialAuth.role === 'member') return 'my-dashboard';
    } catch {
      // ignore
    }
    return 'overview';
  });
  const hasJoinInviteCode = (() => {
    try {
      const code = new URLSearchParams(window.location.search).get('join');
      return Boolean(code && code.trim());
    } catch {
      return false;
    }
  })();
  const [showErpHub, setShowErpHub] = useState<boolean>(
    () => !deepLinkSpeedCustomerCode && !hasJoinInviteCode
  );
  const [hubResetToken, setHubResetToken] = useState<number>(0);
  const [portalSection, setPortalSection] = useState<PortalSectionKey>('olt');
  const [navHistory, setNavHistory] = useState<Array<{ kind: 'hub' } | { kind: 'tab'; tab: NavTab }>>([]);
  const prevNavScreenRef = useRef<{ kind: 'hub' } | { kind: 'tab'; tab: NavTab }>(
    !deepLinkSpeedCustomerCode && !hasJoinInviteCode
      ? { kind: 'hub' }
      : { kind: 'tab', tab: activeTab }
  );
  const skipNavHistoryPushRef = useRef<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(() => hasJoinInviteCode);
  const [requestedAuthPanel, setRequestedAuthPanel] = useState<AuthSidebarPanel | null>(null);
  const [fieldHubState, setFieldHubState] = useState<FieldHubState>({
    teamInviteCode: 'DIP-4829',
    staff: [],
    tasks: [],
  });
  const [fieldSseConnected, setFieldSseConnected] = useState(false);
  const [oltSmsAlertConfig, setOltSmsAlertConfig] = useState<OltSmsAlertConfig>(
    DEFAULT_OLT_SMS_ALERT_CONFIG
  );
  const [oltSmsGatewayInfo, setOltSmsGatewayInfo] = useState<OltSmsGatewayPublicInfo>(
    DEFAULT_OLT_SMS_GATEWAY_INFO
  );
  const [oltSmsUpdating, setOltSmsUpdating] = useState(false);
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
      const savedUplinkCfgs = loadUplinkConfigs();
      const flag = localStorage.getItem('olt_clean_slate_v1');
      const savedPortsRaw = localStorage.getItem('olt_custom_ports_v1');
      if (savedPortsRaw) {
        const parsedPorts = JSON.parse(savedPortsRaw) as unknown;
        if (Array.isArray(parsedPorts) && parsedPorts.length > 0) {
          return (parsedPorts as OltPort[]).map((p) => {
            const rawTotalBw = (Number(p.rxMbps) || 0) + (Number(p.txMbps) || 0);
            const savedLen = savedUplinkCfgs[p.id]?.cableLengthMeters;
            const candidateLen =
              flag !== 'cleared' && typeof savedLen === 'number' && savedLen > 0
                ? Math.round(savedLen)
                : p.measuredCableLengthMeters ?? null;
            const isPollutedLen =
              typeof candidateLen === 'number' &&
              candidateLen > 2000 &&
              rawTotalBw > 2000 &&
              Math.abs(candidateLen - Math.round(rawTotalBw)) <= 2;
            const resolvedLen = isPollutedLen ? null : candidateLen;
            if (isPollutedLen && savedLen === candidateLen) {
              const cfg = savedUplinkCfgs[p.id];
              if (cfg) {
                saveUplinkConfig(p.id, { ...cfg, cableLengthMeters: undefined, tgHops: undefined });
              }
            }
            const capMbps =
              p.group === 'PON'
                ? (p.speed || '').includes('2.5G')
                  ? 2500
                  : 1250
                : isUplinkPort(p)
                ? parseUplinkRatedSpeedMbps(p.speed)
                : 1000;
            const peakRate = Math.max(Number(p.rxMbps) || 0, Number(p.txMbps) || 0);
            const rateScale = capMbps > 0 && peakRate > capMbps ? (capMbps * 0.86) / peakRate : 1;
            const safeRx = Number(((Number(p.rxMbps) || 0) * rateScale).toFixed(1));
            const safeTx = Number(((Number(p.txMbps) || 0) * rateScale).toFixed(1));
            return p.group === 'PON'
              ? {
                  ...p,
                  rxMbps: safeRx,
                  txMbps: safeTx,
                  cableCoreCount:
                    savedCores[p.id] ?? p.cableCoreCount ?? DEFAULT_FIBER_CABLE_CORES,
                  measuredCableLengthMeters: resolvedLen,
                }
              : {
                  ...p,
                  rxMbps: safeRx,
                  txMbps: safeTx,
                  measuredCableLengthMeters: resolvedLen,
                };
          });
        }
      }
      if (flag === 'cleared') {
        return INITIAL_PORTS.map((p) => ({
          ...p,
          status: p.group === 'PON' ? 'Down' : p.status,
          cableCoreCount:
            p.group === 'PON'
              ? savedCores[p.id] ?? p.cableCoreCount ?? DEFAULT_FIBER_CABLE_CORES
              : p.cableCoreCount,
          txPowerDbm: null,
          rxPowerDbm: null,
          temperatureC: null,
          voltageV: null,
          biasMa: null,
          measuredCableLengthMeters: null,
          rxMbps: 0,
          txMbps: 0,
          packetsRx: 0,
          packetsTx: 0,
          crcErrors: 0,
          dropErrors: 0,
        }));
      }
      if (flag === 'custom') {
        return INITIAL_PORTS.map((p) => {
          const isActiveFiberUplink =
            (p.group === 'GE_SFP' || p.group === 'XGE') && p.status === 'Up';
          const savedLen = savedUplinkCfgs[p.id]?.cableLengthMeters;
          const resolvedLen =
            typeof savedLen === 'number' && savedLen > 0
              ? Math.round(savedLen)
              : isActiveFiberUplink
              ? p.measuredCableLengthMeters ?? null
              : null;
          return {
            ...p,
            status: p.group === 'PON' ? 'Down' : p.status,
            cableCoreCount:
              p.group === 'PON'
                ? savedCores[p.id] ?? p.cableCoreCount ?? DEFAULT_FIBER_CABLE_CORES
                : p.cableCoreCount,
            txPowerDbm: isActiveFiberUplink ? p.txPowerDbm : null,
            rxPowerDbm: isActiveFiberUplink ? p.rxPowerDbm : null,
            temperatureC: isActiveFiberUplink ? p.temperatureC : null,
            voltageV: isActiveFiberUplink ? p.voltageV : null,
            biasMa: isActiveFiberUplink ? p.biasMa : null,
            measuredCableLengthMeters: resolvedLen,
            rxMbps: 0,
            txMbps: 0,
            packetsRx: 0,
            packetsTx: 0,
            crcErrors: 0,
            dropErrors: 0,
          };
        });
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
  const [syslogBuffer, setSyslogBuffer] = useState<SyslogCircularBuffer>(() =>
    createSyslogCircularBuffer(INITIAL_SYSLOGS, SYSLOG_CIRCULAR_BUFFER_CAPACITY)
  );
  const syslogs = useMemo(() => readSyslogsNewestFirst(syslogBuffer), [syslogBuffer]);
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
  const fiberHealthAlertsRef = useRef<FiberHealthAlert[]>(fiberHealthAlerts);
  fiberHealthAlertsRef.current = fiberHealthAlerts;
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);
  const rxHistoryRef = useRef<
    Record<string, Array<{ ts: number; rx: number | null; status: OnuDevice['status'] }>>
  >({});

  // Chassis selection & legend filter
  const [selectedPortId, setSelectedPortId] = useState<string | null>(null);
  const [portInsightsPortId, setPortInsightsPortId] = useState<string | null>(null);
  const [opticalDiagnosticPortId, setOpticalDiagnosticPortId] = useState<string | null>(null);
  const [highlightedStatus, setHighlightedStatus] = useState<PortStatus | null>(null);

  // Cross-tab deep linking state
  const [onuFilter, setOnuFilter] = useState<OnuStatus | 'All' | 'Active' | 'Alarm'>('All');
  const [onuPonFilter, setOnuPonFilter] = useState<string>('All');
  const [pendingInspectOnuId, setPendingInspectOnuId] = useState<string | null>(null);
  const [deploymentSubTab, setDeploymentSubTab] = useState<
    | 'topology'
    | 'core-schematic'
    | 'discovery'
    | 'splitters'
    | 'splitter-management'
    | 'audit'
    | 'cable-routes'
    | 'map'
    | 'customer-fiber-map'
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
    datasetState === 'demo'
      ? buildInitialPonHistory(ports, onus)
      : [buildPonSample(ports, onus)]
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
  const workspaceHydratedRef = useRef(false);
  const triggerLoginResyncRef = useRef<(() => void) | null>(null);
  const [manualSyncTick, setManualSyncTick] = useState(0);
  const [directorTooltipTiming, setDirectorTooltipTiming] = useState<{
    delayMs: number;
    durationMs: number;
  }>(() => {
    try {
      const raw = localStorage.getItem('olt_director_tooltip_timing_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { delayMs?: unknown; durationMs?: unknown };
        const d = Number(parsed.delayMs);
        const dur = Number(parsed.durationMs);
        return {
          delayMs: Number.isFinite(d) ? Math.min(800, Math.max(0, Math.round(d))) : 180,
          durationMs: Number.isFinite(dur) ? Math.min(700, Math.max(100, Math.round(dur))) : 280,
        };
      }
    } catch {
      // ignore
    }
    return { delayMs: 180, durationMs: 280 };
  });

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--director-tooltip-delay',
      `${directorTooltipTiming.delayMs}ms`
    );
    document.documentElement.style.setProperty(
      '--director-tooltip-duration',
      `${directorTooltipTiming.durationMs}ms`
    );
    try {
      localStorage.setItem(
        'olt_director_tooltip_timing_v1',
        JSON.stringify(directorTooltipTiming)
      );
    } catch {
      // ignore
    }
  }, [directorTooltipTiming]);

  const [directorPulseSpeed, setDirectorPulseSpeed] = useState<'fast' | 'normal' | 'slow' | 'off'>(
    () => {
      try {
        const saved = localStorage.getItem('olt_director_pulse_speed_v1');
        if (saved === 'fast' || saved === 'normal' || saved === 'slow' || saved === 'off') {
          return saved;
        }
      } catch {
        // ignore
      }
      return 'normal';
    }
  );

  useEffect(() => {
    const presetMap = {
      fast: { pulse: '1.2s', ping: '0.7s' },
      normal: { pulse: '2.8s', ping: '1.4s' },
      slow: { pulse: '5.2s', ping: '2.6s' },
      off: { pulse: '0s', ping: '0s' },
    } as const;
    const cfg = presetMap[directorPulseSpeed];
    document.documentElement.setAttribute('data-director-pulse', directorPulseSpeed);
    document.documentElement.style.setProperty('--director-pulse-duration', cfg.pulse);
    document.documentElement.style.setProperty('--director-ping-duration', cfg.ping);
    try {
      localStorage.setItem('olt_director_pulse_speed_v1', directorPulseSpeed);
    } catch {
      // ignore
    }
  }, [directorPulseSpeed]);

  const [headerPing, setHeaderPing] = useState<{
    ms: number | null;
    status: 'checking' | 'ok' | 'degraded' | 'offline';
  }>({ ms: null, status: 'checking' });

  // Measure real round-trip latency to /api/ping for the header bar indicator
  useEffect(() => {
    let cancelled = false;
    let activeController: AbortController | null = null;

    const measurePing = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setHeaderPing({ ms: null, status: 'offline' });
        return;
      }
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const res = await fetch('/api/ping', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (cancelled) return;
        const elapsed = Math.max(
          1,
          Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
        );
        if (!res.ok) {
          setHeaderPing({ ms: elapsed, status: 'degraded' });
          return;
        }
        setHeaderPing({
          ms: elapsed,
          status: elapsed > 250 ? 'degraded' : 'ok',
        });
      } catch {
        if (cancelled || controller.signal.aborted) return;
        setHeaderPing({ ms: null, status: 'offline' });
      }
    };

    void measurePing();
    const intervalId = window.setInterval(() => {
      void measurePing();
    }, 15000);
    const handleVisibility = () => {
      if (!document.hidden) void measurePing();
    };
    const handleOnline = () => void measurePing();
    const handleOffline = () => setHeaderPing({ ms: null, status: 'offline' });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      activeController?.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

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

    // Helper to refresh latest billing snapshot strictly AFTER workspace restore finishes
    // so customers link to real restored ONUs instead of demo INITIAL_ONUS on a fresh laptop
    const refreshLatestBillingFromServer = async (
      restoredOnus?: OnuDevice[],
      restoredCustomers?: CustomerProfile[]
    ) => {
      if (cancelled) return;
      try {
        const r = await fetch('/api/billing/latest', {
          cache: 'no-store',
          signal: syncAbortController.signal,
        });
        if (!r.ok || cancelled) return;
        const latest = (await r.json().catch(() => null)) as {
          ok?: boolean;
          rawText?: string;
          sessionUrl?: string;
          billingSummary?: BillingPortalSummary;
          syncedAt?: string;
        } | null;
        if (cancelled || !latest?.ok || !latest.rawText) return;
        const targetSessionUrl =
          latest.sessionUrl || latestSyncRefs.current.primaryCustomerUrl;
        const parsed = parseBillingCustomersText(latest.rawText, targetSessionUrl);
        if (parsed.rows.length > 0) {
          const baseOnus =
            Array.isArray(restoredOnus) && restoredOnus.length > 0
              ? restoredOnus
              : latestSyncRefs.current.onus;
          const baseCustomers =
            Array.isArray(restoredCustomers) && restoredCustomers.length > 0
              ? restoredCustomers
              : latestSyncRefs.current.customers;
          const linked = autoLinkCustomersWithOnus(
            parsed.rows,
            baseOnus,
            baseCustomers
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
      } catch {
        // Ignore transient billing cache fetch errors
      }
    };

    const mergeRemoteSnapshots = <
      T extends {
        datasetState?: 'demo' | 'custom' | 'cleared';
        ports?: OltPort[];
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
        snapshotOverflowed?: boolean;
        updatedAt?: string;
        updatedAtMs?: number;
      },
    >(
      primary: T,
      secondary: T | null | undefined
    ): T => {
      if (!secondary) return primary;
      const isCleared = primary.datasetState === 'cleared';
      const pOnus = Array.isArray(primary.onus) ? primary.onus : [];
      const sOnus = Array.isArray(secondary.onus) ? secondary.onus : [];
      const pCusts = Array.isArray(primary.customers) ? primary.customers : [];
      const sCusts = Array.isArray(secondary.customers) ? secondary.customers : [];
      return {
        ...secondary,
        ...primary,
        onus: pOnus.length > 0 || isCleared ? primary.onus : sOnus.length > 0 ? secondary.onus : primary.onus,
        customers:
          pCusts.length > 0 || isCleared
            ? primary.customers
            : sCusts.length > 0
            ? secondary.customers
            : primary.customers,
        ports:
          Array.isArray(primary.ports) && primary.ports.length > 0
            ? primary.ports
            : secondary.ports,
        fiberSplitters:
          Array.isArray(primary.fiberSplitters) && primary.fiberSplitters.length > 0
            ? primary.fiberSplitters
            : secondary.fiberSplitters,
        vlans:
          Array.isArray(primary.vlans) && primary.vlans.length > 0
            ? primary.vlans
            : secondary.vlans,
        dbaProfiles:
          Array.isArray(primary.dbaProfiles) && primary.dbaProfiles.length > 0
            ? primary.dbaProfiles
            : secondary.dbaProfiles,
        discoveredOnus:
          Array.isArray(primary.discoveredOnus) && primary.discoveredOnus.length > 0
            ? primary.discoveredOnus
            : secondary.discoveredOnus,
        ponThresholds: primary.ponThresholds || secondary.ponThresholds,
        billingSummary: primary.billingSummary || secondary.billingSummary,
        oltPortalUrl: primary.oltPortalUrl || secondary.oltPortalUrl,
        primaryCustomerUrl: primary.primaryCustomerUrl || secondary.primaryCustomerUrl,
      };
    };

    // Restore workspace state from /api/workspace/restore AND fresh Firestore client snapshot
    const restoreWorkspaceFromServer = async (
      forceOverride = false
    ): Promise<{ onus?: OnuDevice[]; customers?: CustomerProfile[] } | undefined> => {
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
      if (cancelled) return undefined;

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

      type RestoreSnapshotPayload = {
        datasetState?: 'demo' | 'custom' | 'cleared';
        ports?: OltPort[];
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
        snapshotOverflowed?: boolean;
        updatedAt?: string;
        updatedAtMs?: number;
      };

      const effectiveClientUpdatedAt = forceResync ? '0' : String(localUpdatedMs || '');
      try {
        const ws = (await fetch(
          `/api/workspace/restore?clientUpdatedAt=${encodeURIComponent(effectiveClientUpdatedAt)}${
            forceResync ? '&forceResync=1' : ''
          }`,
          {
            cache: 'no-store',
            headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
            signal: syncAbortController.signal,
          }
        ).then((r) => {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (!r.ok || isInvalidOrPageNotFoundResponse(r.status, ct)) return null;
          return r.json().catch(() => null);
        })) as {
          ok?: boolean;
          source?: string;
          evicted?: boolean;
          outdated?: boolean;
          shouldRestore?: boolean;
          updatedAt?: string;
          updatedAtMs?: number;
          snapshot?: RestoreSnapshotPayload | null;
        } | null;

        if (cancelled) return undefined;

        let chosenSnap: RestoreSnapshotPayload | null =
          ws?.ok && ws.snapshot ? ws.snapshot : null;
        let chosenMs = chosenSnap
          ? ws?.updatedAtMs ||
            chosenSnap.updatedAtMs ||
            (chosenSnap.updatedAt ? Date.parse(chosenSnap.updatedAt) : 0) ||
            0
          : 0;
        let chosenSource = ws?.source || 'server-cache';

        // Always compare against fresh Firestore client snapshot when signed into Firebase
        // even if server-cache returned ok: true, so laptop login sees the latest cloud data
        if (auth.currentUser) {
          try {
            const clientSnap = await loadWorkspaceSnapshotClientFromFirestore({
              preferServer: true,
            });
            if (cancelled) return undefined;
            const fsSnap = clientSnap.snapshot as RestoreSnapshotPayload | null;
            const fsHasCore = Boolean(
              fsSnap &&
                ((fsSnap.datasetState && fsSnap.datasetState !== 'demo') ||
                  (Array.isArray(fsSnap.onus) && fsSnap.onus.length > 0) ||
                  (Array.isArray(fsSnap.customers) && fsSnap.customers.length > 0) ||
                  fsSnap.ponThresholds ||
                  fsSnap.billingSummary)
            );
            if (fsSnap && fsHasCore) {
              if (!chosenSnap || clientSnap.updatedAtMs > chosenMs) {
                chosenSnap = mergeRemoteSnapshots(fsSnap, chosenSnap);
                chosenMs = Math.max(clientSnap.updatedAtMs, chosenMs);
                chosenSource = 'firestore-client';
              } else {
                chosenSnap = mergeRemoteSnapshots(chosenSnap, fsSnap);
              }
            }
          } catch {
            // Ignore client Firestore fallback error if unverified or offline
          }
        }

        if (!chosenSnap) {
          const recoveredFromChunks = await applyChunkedRestoreFallback(
            ws ? 'app-workspace-snapshot-missing' : 'app-workspace-restore-http-error'
          );
          if (!recoveredFromChunks && forceResync && ws?.source === 'none') {
            clearPendingServerResync();
          }
          return undefined;
        }

        const st = chosenSnap;
        const serverMs = chosenMs;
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
          return undefined;
        }

        const isLocalNewer =
          !forceResync &&
          !storageEvicted &&
          localUpdatedMs > 0 &&
          serverMs > 0 &&
          serverMs <= localUpdatedMs;
        if (isLocalNewer) {
          if (forceResync) clearPendingServerResync();
          return undefined;
        }

        // If the chosen cloud snapshot was truncated/overflowed, check chunks for complete records
        const looksTruncated =
          chosenSource === 'firestore-client' &&
          Boolean(
            st.snapshotOverflowed ||
              (Array.isArray(st.onus) && st.onus.length >= 450) ||
              (Array.isArray(st.customers) && st.customers.length >= 550)
          );

        skipWorkspacePersistRef.current = true;
        if (forceResync) clearPendingServerResync();

        if (Array.isArray(st.ports) && st.ports.length > 0) {
          const savedUplinkCfgs = loadUplinkConfigs();
          const restoredPorts = (st.ports as OltPort[]).map((p) => {
            const rawTotalBw = (Number(p.rxMbps) || 0) + (Number(p.txMbps) || 0);
            const savedLen = savedUplinkCfgs[p.id]?.cableLengthMeters;
            const candidateLen =
              typeof savedLen === 'number' && savedLen > 0
                ? Math.round(savedLen)
                : p.measuredCableLengthMeters ?? null;
            const isPollutedLen =
              typeof candidateLen === 'number' &&
              candidateLen > 2000 &&
              rawTotalBw > 2000 &&
              Math.abs(candidateLen - Math.round(rawTotalBw)) <= 2;
            const resolvedLen = isPollutedLen ? null : candidateLen;
            if (isPollutedLen && savedLen === candidateLen) {
              const cfg = savedUplinkCfgs[p.id];
              if (cfg) {
                saveUplinkConfig(p.id, {
                  ...cfg,
                  cableLengthMeters: undefined,
                  tgHops: undefined,
                });
              }
            }
            const capMbps =
              p.group === 'PON'
                ? (p.speed || '').includes('2.5G')
                  ? 2500
                  : 1250
                : isUplinkPort(p)
                ? parseUplinkRatedSpeedMbps(p.speed)
                : 1000;
            const peakRate = Math.max(Number(p.rxMbps) || 0, Number(p.txMbps) || 0);
            const rateScale = capMbps > 0 && peakRate > capMbps ? (capMbps * 0.86) / peakRate : 1;
            return {
              ...p,
              rxMbps: Number(((Number(p.rxMbps) || 0) * rateScale).toFixed(1)),
              txMbps: Number(((Number(p.txMbps) || 0) * rateScale).toFixed(1)),
              measuredCableLengthMeters: resolvedLen,
            };
          });
          setPorts(restoredPorts);
          try {
            localStorage.setItem('olt_custom_ports_v1', JSON.stringify(restoredPorts));
          } catch {
            // ignore
          }
        }
        const isCleared = st.datasetState === 'cleared';
        let restoredOnusResult: OnuDevice[] | undefined;
        let restoredCustomersResult: CustomerProfile[] | undefined;
        if (Array.isArray(st.onus) && (st.onus.length > 0 || isCleared)) {
          restoredOnusResult = st.onus;
          setOnus(st.onus);
          try {
            localStorage.setItem('olt_custom_onus_v1', JSON.stringify(st.onus));
          } catch {
            // ignore
          }
        }
        if (Array.isArray(st.customers) && (st.customers.length > 0 || isCleared)) {
          const enhanced = applyLifetimeSpeedPrefs(st.customers);
          restoredCustomersResult = enhanced;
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
        if (looksTruncated) {
          void applyChunkedRestoreFallback('app-firestore-snapshot-overflowed');
        }
        return { onus: restoredOnusResult, customers: restoredCustomersResult };
      } catch (err: unknown) {
        if (cancelled || syncAbortController.signal.aborted || isAbortLikeError(err)) {
          return undefined;
        }
        const recoveredFromChunks = await applyChunkedRestoreFallback(
          'app-workspace-restore-network-error'
        );
        if (recoveredFromChunks) return undefined;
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
        return undefined;
      } finally {
        if (!cancelled) {
          workspaceHydratedRef.current = true;
        }
      }
    };

    const runFullLoginSync = () => {
      if (cancelled) return;
      void restoreWorkspaceFromServer(true).then((restored) => {
        if (!cancelled) {
          void refreshLatestBillingFromServer(restored?.onus, restored?.customers);
        }
      });
      void fetchOrgStateFromServer().then((srv) => {
        if (cancelled || !srv) return;
        if (srv.company) {
          setCompanySettings(srv.company);
          saveCompanySettings(srv.company);
        }
        if (srv.profiles && srv.profiles.length > 0) {
          setTeamProfiles(srv.profiles);
          saveTeamProfiles(srv.profiles);
        }
      });
      if (auth.currentUser) {
        void loadCompanyProfileFromFirestore()
          .then((cloudCompany) => {
            if (!cancelled && cloudCompany) {
              setCompanySettings(cloudCompany);
              saveCompanySettings(cloudCompany);
            }
          })
          .catch(() => undefined);
        void loadTeamProfilesFromFirestore()
          .then((cloudProfiles) => {
            if (!cancelled && cloudProfiles && cloudProfiles.length > 0) {
              setTeamProfiles(cloudProfiles);
              saveTeamProfiles(cloudProfiles);
            }
          })
          .catch(() => undefined);
      }
    };
    triggerLoginResyncRef.current = runFullLoginSync;

    // Wait for initial workspace restore before running /api/billing/latest
    void restoreWorkspaceFromServer().then((restored) => {
      if (!cancelled) {
        void refreshLatestBillingFromServer(restored?.onus, restored?.customers);
      }
    });

    const handleServerAwake = () => {
      if (!cancelled) {
        void restoreWorkspaceFromServer();
      }
    };
    const handleRecoverConnection = () => {
      if (!cancelled) {
        void restoreWorkspaceFromServer(true).then((restored) => {
          if (!cancelled) {
            void refreshLatestBillingFromServer(restored?.onus, restored?.customers);
          }
        });
      }
    };
    const handleStorageSyncedFromPremount = () => {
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
        const rawFlag = localStorage.getItem('olt_clean_slate_v1');
        if (rawFlag === 'custom' || rawFlag === 'cleared') {
          setDatasetState(rawFlag);
        }
        setHealthCheckReport(runLocalStorageHealthCheck());
      } catch {
        // Ignore storage parse error
      }
    };
    window.addEventListener('olt-server-awake', handleServerAwake);
    window.addEventListener('olt-recover-connection', handleRecoverConnection);
    window.addEventListener('olt-workspace-synced', handleStorageSyncedFromPremount);
    window.addEventListener('olt-chunked-restore-applied', handleStorageSyncedFromPremount);

    let lastRestoredUid: string | null = auth.currentUser?.uid ?? null;
    const unsubAuthRestore = onAuthStateChanged(auth, (fbUser) => {
      if (!cancelled && fbUser && fbUser.uid !== lastRestoredUid) {
        lastRestoredUid = fbUser.uid;
        void restoreWorkspaceFromServer(true).then((restored) => {
          if (!cancelled) {
            void refreshLatestBillingFromServer(restored?.onus, restored?.customers);
          }
        });
      } else if (!fbUser) {
        lastRestoredUid = null;
      }
    });

    return () => {
      cancelled = true;
      triggerLoginResyncRef.current = null;
      unsubAuthRestore();
      window.removeEventListener('olt-server-awake', handleServerAwake);
      window.removeEventListener('olt-recover-connection', handleRecoverConnection);
      window.removeEventListener('olt-workspace-synced', handleStorageSyncedFromPremount);
      window.removeEventListener('olt-chunked-restore-applied', handleStorageSyncedFromPremount);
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

  const portsRef = useRef<OltPort[]>(ports);
  portsRef.current = ports;
  const liveUplinkRatesAtRef = useRef<Record<string, number>>({});

  const persistPortsState = useCallback((nextPorts: OltPort[]) => {
    portsRef.current = nextPorts;
    setPorts(nextPorts);
    try {
      localStorage.setItem('olt_custom_ports_v1', JSON.stringify(nextPorts));
    } catch {
      // ignore storage errors
    }
  }, []);

  const applyPortUpdates = useCallback(
    (updates: Array<Partial<OltPort> & { id: string }>) => {
      if (!Array.isArray(updates) || updates.length === 0) return;
      const updateMap = new Map<string, Partial<OltPort> & { id: string }>();
      const registerAlias = (key: string, u: Partial<OltPort> & { id: string }) => {
        if (key && !updateMap.has(key)) updateMap.set(key, u);
      };
      const nowMs = Date.now();
      for (const u of updates) {
        const upId = String(u.id || '').trim().toUpperCase();
        registerAlias(upId, u);
        if (u.label) registerAlias(String(u.label).trim().toUpperCase(), u);
        if (u.slotPort) registerAlias(String(u.slotPort).trim().toUpperCase(), u);
        if (/^GE[1-4]$/.test(upId)) registerAlias(`GE_CU_${upId.slice(2)}`, u);
        if (/^GE[5-8]$/.test(upId)) registerAlias(`GE_SFP_${Number(upId.slice(2)) - 4}`, u);
        if (/^GE_CU_[1-4]$/.test(upId)) registerAlias(`GE${upId.slice(-1)}`, u);
        if (/^GE_SFP_[1-4]$/.test(upId)) registerAlias(`GE${Number(upId.slice(-1)) + 4}`, u);

        if (
          u.group !== 'PON' &&
          typeof u.rxMbps === 'number' &&
          typeof u.txMbps === 'number' &&
          (u.rxMbps > 0 || u.txMbps > 0)
        ) {
          liveUplinkRatesAtRef.current[upId] = nowMs;
        }
      }
      const savedUplinkCfgs = loadUplinkConfigs();
      setPorts((prev) => {
        const nextPorts = prev.map((p) => {
          const patch =
            updateMap.get(p.id.toUpperCase()) ||
            updateMap.get(p.label.toUpperCase()) ||
            updateMap.get(p.slotPort.toUpperCase());
          if (!patch) return p;
          const nextStatus = patch.status ?? p.status;
          const linkStillUp = nextStatus === 'Up';
          const savedCfgLen = savedUplinkCfgs[p.id]?.cableLengthMeters;
          const incomingLen =
            typeof patch.measuredCableLengthMeters === 'number' &&
            Number.isFinite(patch.measuredCableLengthMeters) &&
            patch.measuredCableLengthMeters > 0
              ? patch.measuredCableLengthMeters
              : undefined;
          const resolvedLen =
            incomingLen ??
            (typeof savedCfgLen === 'number' && savedCfgLen > 0 ? Math.round(savedCfgLen) : undefined) ??
            p.measuredCableLengthMeters;
          const capMbps =
            p.group === 'PON'
              ? (patch.speed || p.speed || '').includes('2.5G')
                ? 2500
                : 1250
              : isUplinkPort(p)
              ? parseUplinkRatedSpeedMbps(patch.speed || p.speed)
              : 1000;
          const rawRx = typeof patch.rxMbps === 'number' ? patch.rxMbps : p.rxMbps;
          const rawTx = typeof patch.txMbps === 'number' ? patch.txMbps : p.txMbps;
          const peakR = Math.max(rawRx || 0, rawTx || 0);
          const rScale = capMbps > 0 && peakR > capMbps ? (capMbps * 0.88) / peakR : 1;
          if (
            p.group !== 'PON' &&
            typeof patch.rxMbps === 'number' &&
            typeof patch.txMbps === 'number' &&
            (patch.rxMbps > 0 || patch.txMbps > 0)
          ) {
            liveUplinkRatesAtRef.current[p.id.toUpperCase()] = nowMs;
          }
          return {
            ...p,
            ...patch,
            id: p.id,
            label: p.label,
            slotPort: p.slotPort,
            alias: p.alias,
            rxMbps: Number(((rawRx || 0) * rScale).toFixed(1)),
            txMbps: Number(((rawTx || 0) * rScale).toFixed(1)),
            txPowerDbm:
              patch.txPowerDbm !== undefined && patch.txPowerDbm !== null
                ? patch.txPowerDbm
                : linkStillUp
                ? p.txPowerDbm
                : null,
            rxPowerDbm:
              patch.rxPowerDbm !== undefined && patch.rxPowerDbm !== null
                ? patch.rxPowerDbm
                : linkStillUp
                ? p.rxPowerDbm
                : null,
            temperatureC:
              patch.temperatureC !== undefined && patch.temperatureC !== null
                ? patch.temperatureC
                : linkStillUp
                ? p.temperatureC
                : null,
            voltageV:
              patch.voltageV !== undefined && patch.voltageV !== null
                ? patch.voltageV
                : linkStillUp
                ? p.voltageV
                : null,
            biasMa:
              patch.biasMa !== undefined && patch.biasMa !== null
                ? patch.biasMa
                : linkStillUp
                ? p.biasMa
                : null,
            measuredCableLengthMeters: resolvedLen ?? null,
          };
        });
        portsRef.current = nextPorts;
        try {
          localStorage.setItem('olt_custom_ports_v1', JSON.stringify(nextPorts));
        } catch {
          // ignore
        }
        return nextPorts;
      });
    },
    []
  );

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

    const prevPorts = portsRef.current;
    const activeFiberUplinks = prevPorts.filter(
      (p) => (p.group === 'GE_SFP' || p.group === 'XGE') && p.status === 'Up'
    );
    const activeCopperUplinks =
      activeFiberUplinks.length === 0
        ? prevPorts.filter((p) => p.group === 'GE_COPPER' && p.status === 'Up')
        : [];
    const activeUplinkIds = new Set(
      (activeFiberUplinks.length > 0 ? activeFiberUplinks : activeCopperUplinks).map((p) => p.id)
    );
    const divisor = Math.max(1, activeUplinkIds.size);
    const nowMs = Date.now();

    const nextPorts = prevPorts.map((p) => {
      if (p.group !== 'PON') {
        // Keep real OLT CGI hardware uplink Mbps if refreshed recently (< 5 min)
        const liveRateTs = liveUplinkRatesAtRef.current[p.id.toUpperCase()] || 0;
        if (liveRateTs > 0 && nowMs - liveRateTs < 5 * 60 * 1000) {
          return p;
        }
        if (onus.length === 0) {
          return { ...p, rxMbps: 0, txMbps: 0 };
        }
        if (activeUplinkIds.has(p.id)) {
          const ratedMbps = parseUplinkRatedSpeedMbps(p.speed);
          const rawDown = totalRx / divisor;
          const rawUp = totalTx / divisor;
          const peakRaw = Math.max(rawDown, rawUp);
          const scale =
            ratedMbps > 0 && peakRaw > ratedMbps * 0.86 ? (ratedMbps * 0.84) / peakRaw : 1;
          return {
            ...p,
            rxMbps: Number((rawDown * scale).toFixed(1)),
            txMbps: Number((rawUp * scale).toFixed(1)),
          };
        }
        return p;
      }
      const st = ponStats.get(p.id);
      const maxPonMbps = (p.speed || '').includes('2.5G') ? 2500 : 1250;
      const rawPonRx = st ? st.tx : 0;
      const rawPonTx = st ? st.rx : 0;
      const peakPon = Math.max(rawPonRx, rawPonTx);
      const ponScale = peakPon > maxPonMbps * 0.94 ? (maxPonMbps * 0.92) / peakPon : 1;
      return {
        ...p,
        status: st && st.online > 0 ? ('Up' as const) : p.status,
        rxMbps: Number((rawPonRx * ponScale).toFixed(1)),
        txMbps: Number((rawPonTx * ponScale).toFixed(1)),
      };
    });

    persistPortsState(nextPorts);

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
      const nextPt = buildPonSample(nextPorts, onus, `${hh}:${mm}:${ss}`, undefined, now.getTime());
      return appendAndTrim60MinHistory(prev, nextPt);
    });
  }, [onus, datasetState, persistPortsState]);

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
          ...(typeof prev.batteryVoltageV === 'number' && prev.batteryVoltageV > 0
            ? {
                batteryVoltageV: Number(
                  Math.max(13.56, Math.min(13.72, prev.batteryVoltageV + (Math.random() - 0.5) * 0.04)).toFixed(2)
                ),
              }
            : {}),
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
          return appendAndTrim60MinHistory(prev, nextPt);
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
          return appendAndTrim60MinHistory(prev, nextPt);
        });
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [livePolling, datasetState, onus, ports]);

  const appendSyslog = useCallback(
    (severity: SyslogEntry['severity'], module: string, message: string) => {
      const now = new Date();
      const ts = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 8)}`;
      setSyslogBuffer((prev) =>
        pushSyslogCircularBuffer(prev, { timestamp: ts, severity, module, message })
      );
    },
    []
  );

  const handleSaveConfig = useCallback(() => {
    if (isReadOnlyRef.current) {
      notify('Staff / Share Partner মোডে কনফিগারেশন সেভ করার অনুমতি নেই।');
      return;
    }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Staff বা Share Partner পোর্ট সেটিংস পরিবর্তন করতে পারবেন না।');
        return;
      }
      if (patch.cableCoreCount) {
        savePonCableCoreCount(portId, patch.cableCoreCount);
      }
      const targetPort = portsRef.current.find((p) => p.id === portId);
      if (targetPort && isUplinkPort(targetPort) && patch.measuredCableLengthMeters !== undefined) {
        const existingCfg = loadUplinkConfigs()[portId] || {};
        const nextLen =
          typeof patch.measuredCableLengthMeters === 'number' &&
          Number.isFinite(patch.measuredCableLengthMeters) &&
          patch.measuredCableLengthMeters > 0
            ? Math.round(patch.measuredCableLengthMeters)
            : undefined;
        saveUplinkConfig(portId, {
          ...existingCfg,
          cableLengthMeters: nextLen,
          tgHops: nextLen ? existingCfg.tgHops : undefined,
        });
      }
      setPorts((prev) => {
        const nextPorts = prev.map((p) => (p.id === portId ? { ...p, ...patch } : p));
        portsRef.current = nextPorts;
        try {
          localStorage.setItem('olt_custom_ports_v1', JSON.stringify(nextPorts));
        } catch {
          // ignore
        }
        return nextPorts;
      });
      setUnsavedChanges(true);
      appendSyslog('NOTICE', 'PORT', `Updated interface ${portId} configuration.`);
      notify(`Port ${portId} settings applied.`);
    },
    [appendSyslog, notify]
  );

  const handleChangePonCableCores = useCallback(
    (ponPortId: string, cores: FiberCableCoreCount) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ক্যাবল কোর পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ক্যাবল কোর পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: SNMP Scanner সেটিংস পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Pending ONU ডিসমিস করার অনুমতি নেই।');
        return;
      }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: ডিসমিস করা MAC তালিকা মুছে ফেলার অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: ONU অনুমোদন করার অনুমতি নেই।');
      return;
    }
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
      ponTechnology: inferPonTechnology({
        model: disc.model,
        sn: disc.sn,
        ponPortLabel: disc.ponPortId,
        lineProfile: config.lineProfile,
        oltModel: systemInfo.model,
      }),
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU রিবুট করার অনুমতি নেই।');
        return;
      }
      const target = onus.find((o) => o.id === onuId);
      if (!target) return;
      appendSyslog('NOTICE', 'ONU-OAM', `Sent warm reboot command to ${target.name} (${target.sn}).`);
      notify(`Rebooting ONU ${target.name}...`);
    },
    [onus, appendSyslog, notify]
  );

  const handleDeleteOnu = useCallback(
    (onuId: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU মুছে ফেলার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU তথ্য পরিবর্তন করার অনুমতি নেই।');
        return;
      }
      persistOnus(onus.map((o) => (o.id === onuId ? { ...o, ...patch } : o)));
      setUnsavedChanges(true);
      notify('ONU configuration updated.');
    },
    [onus, persistOnus, notify]
  );

  const handleBatchRebootOnus = useCallback(
    (onuIds: string[]) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU রিবুট করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU মুছে ফেলার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: VLAN পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU পোর্ট পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: ONU নাম পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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

  const handleReauthorizeOnuResult = useCallback(
    (
      onu: OnuDevice,
      ok: boolean,
      message: string,
      commandsCount: number,
      transport?: string
    ) => {
      const transportTag = transport ? ` via ${transport.toUpperCase()}` : '';
      appendSyslog(
        ok ? 'INFO' : 'ERROR',
        'ONU-AUTH',
        `${ok ? 'Re-authorized' : 'Re-authorization failed for'} ${onu.name} (${onu.ponPortId}/${onu.onuIndex}, MAC ${onu.mac}, ${commandsCount} cmds${transportTag}): ${message}`
      );
      if (ok) {
        const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
        setOnus((prev) =>
          prev.map((item) =>
            item.id === onu.id
              ? { ...item, active: true, lastSeen: nowStr }
              : item
          )
        );
      }
    },
    [appendSyslog]
  );

  const handleReauthorizeBatchComplete = useCallback(
    (summary: { succeeded: number; failed: number; total: number }) => {
      if (summary.failed === 0 && summary.succeeded > 0) {
        notify(`${summary.succeeded}টি ONU সফলভাবে OLT-তে Re-authorize হয়েছে।`);
      } else if (summary.succeeded > 0 && summary.failed > 0) {
        notify(
          `Re-authorization সম্পন্ন: ${summary.succeeded}টি সফল, ${summary.failed}টি ব্যর্থ হয়েছে।`
        );
      } else if (summary.failed > 0) {
        notify(
          `${summary.failed}টি ONU Re-authorize ব্যর্থ হয়েছে — বিস্তারিত Queue প্যানেলে দেখুন।`
        );
      }
    },
    [notify]
  );

  const handleUpdatePonThresholds = useCallback(
    (next: PonThresholdConfig) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Threshold পরিবর্তনের অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: অ্যালার্ম পরিবর্তনের অনুমতি নেই।');
        return;
      }
      setAlarms((prev) =>
        prev.map((a) => (a.id === alarmId ? { ...a, acknowledged: true } : a))
      );
      notify('Alarm acknowledged.');
    },
    [notify]
  );

  const handleClearAlarm = useCallback(
    (alarmId: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: অ্যালার্ম মুছে ফেলার অনুমতি নেই।');
        return;
      }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: VLAN তৈরি করার অনুমতি নেই।');
      return;
    }
    persistVlans([...vlans, vlan].sort((a, b) => a.id - b.id));
    setUnsavedChanges(true);
    appendSyslog('INFO', 'VLAN', `Created VLAN ${vlan.id} (${vlan.name}).`);
    notify(`VLAN ${vlan.id} created.`);
  };

  const handleDeleteVlan = (vlanId: number) => {
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: VLAN মুছে ফেলার অনুমতি নেই।');
      return;
    }
    persistVlans(vlans.filter((v) => v.id !== vlanId));
    setUnsavedChanges(true);
    notify(`VLAN ${vlanId} removed.`);
  };

  const handleToggleVlanPort = (vlanId: number, portId: string) => {
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: VLAN পোর্ট পরিবর্তনের অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: DBA প্রোফাইল তৈরি করার অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: কাউন্টার রিসেট করার অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: OLT রিবুট করার অনুমতি নেই।');
      setRebootModalOpen(false);
      return;
    }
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

  // Isolate OltChassis from high-frequency uptime ticks while keeping hardware telemetry fresh
  const chassisSystemInfo = useMemo<OltSystemInfo>(
    () => systemInfo,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      systemInfo.model,
      systemInfo.hostname,
      systemInfo.serialNumber,
      systemInfo.temperatureC,
      systemInfo.cpuPercent,
      systemInfo.memoryPercent,
      systemInfo.powerCount,
      systemInfo.powerState,
      systemInfo.fanCount,
      systemInfo.fanState,
      systemInfo.fanRpm,
      systemInfo.psuVoltages,
      systemInfo.batteryVoltageV,
      systemInfo.upsVoltageV,
      systemInfo.batteryChargePct,
      systemInfo.batteryState,
      systemInfo.upsInputState,
    ]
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: ডেটা মুছে ফেলার অনুমতি নেই।');
      setClearConfirmOpen(false);
      return;
    }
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
      batteryVoltageV: null,
      upsVoltageV: null,
      batteryChargePct: null,
      batteryState: 'Unavailable',
      upsInputState: 'Unavailable',
    }));
    setTrafficSeries((prev) => prev.map((pt) => ({ ...pt, txMbps: 0, rxMbps: 0 })));
    const clearedPorts: OltPort[] = portsRef.current.map((p) => ({
      ...p,
      status: p.group === 'PON' ? 'Down' : p.status,
      txPowerDbm: null,
      rxPowerDbm: null,
      temperatureC: null,
      voltageV: null,
      biasMa: null,
      measuredCableLengthMeters: null,
      rxMbps: 0,
      txMbps: 0,
      packetsRx: 0,
      packetsTx: 0,
      crcErrors: 0,
      dropErrors: 0,
    }));
    persistPortsState(clearedPorts);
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Staff বা Share Partner কাস্টমার যোগ করতে পারবেন না।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Staff বা Share Partner কাস্টমার তথ্য Edit করতে পারবেন না।');
        return;
      }
      persistCustomers(customers.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      setUnsavedChanges(true);
      notify('কাস্টমার তথ্য আপডেট করা হয়েছে।');
    },
    [customers, persistCustomers, notify]
  );

  const handleDeleteCustomer = useCallback(
    (id: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Staff বা Share Partner কাস্টমার Delete করতে পারবেন না।');
        return;
      }
      const target = customers.find((c) => c.id === id);
      persistCustomers(customers.filter((c) => c.id !== id));
      setUnsavedChanges(true);
      if (target) notify(`কাস্টমার ${target.fullName} মুছে ফেলা হয়েছে।`);
    },
    [customers, persistCustomers, notify]
  );

  const handleAutoImportCustomersFromOnus = useCallback(() => {
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: নতুন কাস্টমার ইম্পোর্ট করার অনুমতি নেই।');
      return;
    }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: স্প্লিটার যোগ করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: স্প্লিটার পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: স্প্লিটার মুছে ফেলার অনুমতি নেই।');
        return;
      }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: স্প্লিটার তৈরি করার অনুমতি নেই।');
      return;
    }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: স্প্লিটার অ্যাসাইন করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: স্প্লিটার পরিবর্তনের অনুমতি নেই।');
        return;
      }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: কাস্টমার লিংক পরিবর্তনের অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: স্ন্যাপশট সেভ করার অনুমতি নেই।');
      return;
    }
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
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: স্ন্যাপশট মুছে ফেলার অনুমতি নেই।');
      return;
    }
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
    portUpdates,
    silent = false,
  }: {
    onus?: OnuDevice[];
    customers?: CustomerProfile[];
    billingSummary?: BillingPortalSummary | null;
    mode: 'merge' | 'replace';
    sysPatch?: Partial<OltSystemInfo>;
    portUpdates?: Array<Partial<OltPort> & { id: string }>;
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

    if (isLeavingDemo || (portUpdates && portUpdates.length > 0)) {
      const updateMap = new Map<string, Partial<OltPort> & { id: string }>();
      const registerAlias = (key: string, u: Partial<OltPort> & { id: string }) => {
        if (key && !updateMap.has(key)) updateMap.set(key, u);
      };
      const nowMs = Date.now();
      for (const u of portUpdates || []) {
        const upId = String(u.id || '').trim().toUpperCase();
        registerAlias(upId, u);
        if (u.label) registerAlias(String(u.label).trim().toUpperCase(), u);
        if (u.slotPort) registerAlias(String(u.slotPort).trim().toUpperCase(), u);
        if (/^GE[1-4]$/.test(upId)) registerAlias(`GE_CU_${upId.slice(2)}`, u);
        if (/^GE[5-8]$/.test(upId)) registerAlias(`GE_SFP_${Number(upId.slice(2)) - 4}`, u);
        if (/^GE_CU_[1-4]$/.test(upId)) registerAlias(`GE${upId.slice(-1)}`, u);
        if (/^GE_SFP_[1-4]$/.test(upId)) registerAlias(`GE${Number(upId.slice(-1)) + 4}`, u);

        if (
          u.group !== 'PON' &&
          typeof u.rxMbps === 'number' &&
          typeof u.txMbps === 'number' &&
          (u.rxMbps > 0 || u.txMbps > 0)
        ) {
          liveUplinkRatesAtRef.current[upId] = nowMs;
        }
      }
      const savedUplinkCfgs = loadUplinkConfigs();
      const hasLiveOltPortUpdates = Boolean(portUpdates && portUpdates.length > 0);
      const nextPorts = portsRef.current.map((p) => {
        const savedCfgLen = savedUplinkCfgs[p.id]?.cableLengthMeters;
        const patch =
          updateMap.get(p.id.toUpperCase()) ||
          updateMap.get(p.label.toUpperCase()) ||
          updateMap.get(p.slotPort.toUpperCase());
        const shouldResetDemoPort =
          isLeavingDemo &&
          (p.group === 'PON' ||
            (hasLiveOltPortUpdates &&
              (!patch ||
                patch.status !== 'Up' ||
                (patch.txPowerDbm !== undefined && patch.txPowerDbm !== null) ||
                (patch.rxPowerDbm !== undefined && patch.rxPowerDbm !== null))));
        const basePort = shouldResetDemoPort
          ? {
              ...p,
              txPowerDbm: null,
              rxPowerDbm: null,
              temperatureC: null,
              voltageV: null,
              biasMa: null,
              measuredCableLengthMeters:
                typeof savedCfgLen === 'number' && savedCfgLen > 0 ? Math.round(savedCfgLen) : null,
              rxMbps: 0,
              txMbps: 0,
              packetsRx: 0,
              packetsTx: 0,
              crcErrors: 0,
              dropErrors: 0,
            }
          : isLeavingDemo
          ? {
              ...p,
              measuredCableLengthMeters:
                typeof savedCfgLen === 'number' && savedCfgLen > 0
                  ? Math.round(savedCfgLen)
                  : p.measuredCableLengthMeters,
            }
          : p;
        if (!patch) return basePort;
        const nextStatus = patch.status ?? basePort.status;
        const linkStillUp = nextStatus === 'Up';
        const incomingLen =
          typeof patch.measuredCableLengthMeters === 'number' &&
          Number.isFinite(patch.measuredCableLengthMeters) &&
          patch.measuredCableLengthMeters > 0
            ? patch.measuredCableLengthMeters
            : undefined;
        const resolvedLen =
          incomingLen ??
          (typeof savedCfgLen === 'number' && savedCfgLen > 0 ? Math.round(savedCfgLen) : undefined) ??
          basePort.measuredCableLengthMeters;
        const capMbps =
          p.group === 'PON'
            ? (patch.speed || basePort.speed || '').includes('2.5G')
              ? 2500
              : 1250
            : isUplinkPort(p)
            ? parseUplinkRatedSpeedMbps(patch.speed || basePort.speed)
            : 1000;
        const rawRx = typeof patch.rxMbps === 'number' ? patch.rxMbps : basePort.rxMbps;
        const rawTx = typeof patch.txMbps === 'number' ? patch.txMbps : basePort.txMbps;
        const peakR = Math.max(rawRx || 0, rawTx || 0);
        const rScale = capMbps > 0 && peakR > capMbps ? (capMbps * 0.88) / peakR : 1;
        if (
          p.group !== 'PON' &&
          typeof patch.rxMbps === 'number' &&
          typeof patch.txMbps === 'number' &&
          (patch.rxMbps > 0 || patch.txMbps > 0)
        ) {
          liveUplinkRatesAtRef.current[p.id.toUpperCase()] = nowMs;
        }
        return {
          ...basePort,
          ...patch,
          id: p.id,
          label: p.label,
          slotPort: p.slotPort,
          alias: p.alias,
          rxMbps: Number(((rawRx || 0) * rScale).toFixed(1)),
          txMbps: Number(((rawTx || 0) * rScale).toFixed(1)),
          txPowerDbm:
            patch.txPowerDbm !== undefined && patch.txPowerDbm !== null
              ? patch.txPowerDbm
              : linkStillUp
              ? basePort.txPowerDbm
              : null,
          rxPowerDbm:
            patch.rxPowerDbm !== undefined && patch.rxPowerDbm !== null
              ? patch.rxPowerDbm
              : linkStillUp
              ? basePort.rxPowerDbm
              : null,
          temperatureC:
            patch.temperatureC !== undefined && patch.temperatureC !== null
              ? patch.temperatureC
              : linkStillUp
              ? basePort.temperatureC
              : null,
          voltageV:
            patch.voltageV !== undefined && patch.voltageV !== null
              ? patch.voltageV
              : linkStillUp
              ? basePort.voltageV
              : null,
          biasMa:
            patch.biasMa !== undefined && patch.biasMa !== null
              ? patch.biasMa
              : linkStillUp
              ? basePort.biasMa
              : null,
          measuredCableLengthMeters: resolvedLen ?? null,
        };
      });
      persistPortsState(nextPorts);
      if (isLeavingDemo) {
        setPonTrafficHistory([buildPonSample(nextPorts, finalOnus)]);
      }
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
        const syncOutcome = await runSafeSync(
          async (signal) => {
            if (signal.aborted || cancelled) return null;
            const [oltResp, olt2Resp, billingResp] = await Promise.all([
              autoSyncConfig.oltUrl
                ? postJsonWithRetry<{
                    ok?: boolean;
                    rawText?: string;
                    message?: string;
                    cloudUnreachable?: boolean;
                    timedOut?: boolean;
                    sysInfoPatch?: Record<string, number | string>;
                    portUpdates?: Array<Partial<OltPort> & { id: string }>;
                  }>(
                    '/api/olt/sync',
                    {
                      url: autoSyncConfig.oltUrl,
                      username: autoSyncConfig.oltUsername || undefined,
                      password: autoSyncConfig.oltPassword || undefined,
                      oltSlot: 'primary',
                    },
                    'OLT-1 sync failed.',
                    1,
                    signal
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
                    portUpdates?: Array<Partial<OltPort> & { id: string }>;
                  }>(
                    '/api/olt/sync',
                    {
                      url: autoSyncConfig.secondaryOltUrl,
                      username: (autoSyncConfig.secondaryOltUsername || autoSyncConfig.oltUsername) || undefined,
                      password: autoSyncConfig.secondaryOltPassword || autoSyncConfig.oltPassword || undefined,
                      oltSlot: 'secondary',
                    },
                    'OLT-2 (103.148.72.28) sync failed.',
                    1,
                    signal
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
                    'Billing sync failed.',
                    1,
                    signal
                  )
                : Promise.resolve(null),
            ]);

            if (signal.aborted || cancelled) return null;
            return { oltResp, olt2Resp, billingResp };
          },
          { timeoutMs: 45000 }
        );

        if (!syncOutcome || cancelled) return;
        const { oltResp, olt2Resp, billingResp } = syncOutcome;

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
          billingResp?.billingSummary ||
          (oltResp?.portUpdates && oltResp.portUpdates.length > 0)
        ) {
          latestSyncRefs.current.applySync({
            onus: incomingOnus.length > 0 ? incomingOnus : undefined,
            customers: linked.customers.length > 0 ? linked.customers : undefined,
            billingSummary: billingResp?.billingSummary || undefined,
            mode: 'merge',
            sysPatch: oltResp?.sysInfoPatch,
            portUpdates: oltResp?.portUpdates,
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
      cancelActiveSync();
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

  // Trigger safe single-flight sync on network reconnect and abort active syncs on pagehide/unmount
  useEffect(() => {
    return bindSafeNetworkSync(
      async (signal) => {
        return await safeSyncData(signal);
      },
      { timeoutMs: 15000 }
    );
  }, []);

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
    if (!workspaceHydratedRef.current) return;
    if (datasetState === 'demo') return;
    if (hasPendingServerResync()) return;
    if (skipWorkspacePersistRef.current) {
      skipWorkspacePersistRef.current = false;
      return;
    }
    let cancelled = false;
    const backupAbortController = new AbortController();
    const timer = setTimeout(async () => {
      if (cancelled || backupAbortController.signal.aborted) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      if (cancelled || backupAbortController.signal.aborted) return;
      const snapshotPayload = {
        datasetState,
        onus,
        customers,
        ports,
        fiberSplitters,
        discoveredOnus,
        vlans,
        systemInfo,
        alarms,
        fiberHealthAlerts,
        dbaProfiles,
        ponThresholds,
        billingSummary,
        activeTab,
        oltPortalUrl,
        primaryCustomerUrl,
      };
      const clientHandlesFirestore = Boolean(auth.currentUser?.emailVerified);
      if (clientHandlesFirestore) {
        void saveWorkspaceSnapshotClientToFirestore(snapshotPayload, {
          signal: backupAbortController.signal,
        }).catch(() => undefined);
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
        signal: backupAbortController.signal,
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
          if (cancelled || backupAbortController.signal.aborted || isAbortLikeError(err)) {
            return;
          }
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
      backupAbortController.abort('cancelled_by_user_or_unmount');
    };
  }, [
    datasetState,
    onus,
    customers,
    ports,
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
      const matchedStaff =
        teamProfiles.find(
          (p) => p.role === 'staff' && p.username.toLowerCase() === operatorName.toLowerCase()
        ) || teamProfiles.find((p) => p.role === 'staff');
      if (matchedStaff) {
        setActiveProfileId(matchedStaff.id);
        saveActiveProfileId(matchedStaff.id);
      }
      setActiveTab('field-staff');
      setShowErpHub(false);
    } else if (role === 'member') {
      const matchedPartner =
        teamProfiles.find(
          (p) =>
            p.role === 'share_partner' &&
            p.username.toLowerCase() === operatorName.toLowerCase()
        ) || teamProfiles.find((p) => p.role === 'share_partner');
      if (matchedPartner) {
        setActiveProfileId(matchedPartner.id);
        saveActiveProfileId(matchedPartner.id);
      }
      if (options?.targetTab) {
        setActiveTab(options.targetTab);
      }
      setShowErpHub(false);
    } else {
      const matchedAdmin =
        teamProfiles.find(
          (p) => p.role === 'admin' && p.username.toLowerCase() === operatorName.toLowerCase()
        ) || teamProfiles.find((p) => p.role === 'admin');
      if (matchedAdmin) {
        setActiveProfileId(matchedAdmin.id);
        saveActiveProfileId(matchedAdmin.id);
      }
      if (options?.targetTab) {
        setActiveTab(options.targetTab);
        try {
          localStorage.setItem('olt_active_tab_v1', options.targetTab);
        } catch {
          // ignore
        }
        setShowErpHub(false);
      }
    }
    setMobileSidebarOpen(false);
    // Force a fresh server + Firestore workspace/billing/org sync on login
    // so logging in from a laptop always displays up-to-date information
    triggerLoginResyncRef.current?.();
    appendSyslog(
      'INFO',
      'AUTH',
      `${
        role === 'staff' ? 'Field Staff' : role === 'member' ? 'User' : 'Operator'
      } ${operatorName} logged in to OLT console.`
    );
  };

  const handleOpenProfileSettings = useCallback(
    (initialTab: 'my-profile' | 'company-info' | 'role-access' | 'switch-account' = 'my-profile') => {
      setProfileSettingsInitialTab(initialTab);
      setProfileSettingsOpen(true);
    },
    []
  );

  const handleSaveCompanySettings = useCallback(
    (next: CompanyProfileSettings) => {
      if (isReadOnlyRef.current) {
        notify('শুধুমাত্র Admin কোম্পানির তথ্য পরিবর্তন করতে পারবেন।');
        return;
      }
      setCompanySettings(next);
      saveCompanySettings(next);
      void saveOrgStateToServer({ company: next, actorRole: 'admin' });
      void saveCompanyProfileToFirestore(next).catch(() => undefined);
    },
    [notify]
  );

  const handleSaveTeamProfiles = useCallback(
    (next: TeamMemberProfile[]) => {
      if (isReadOnlyRef.current) {
        notify('শুধুমাত্র Admin প্রোফাইল ও পারমিশন পরিবর্তন করতে পারবেন।');
        return;
      }
      setTeamProfiles(next);
      saveTeamProfiles(next);
      void saveOrgStateToServer({ profiles: next, actorRole: 'admin' });
      void saveTeamProfilesToFirestore(next).catch(() => undefined);
    },
    [notify]
  );

  const handleSwitchActiveProfile = useCallback(
    (profile: TeamMemberProfile) => {
      setActiveProfileId(profile.id);
      saveActiveProfileId(profile.id);

      const mappedRole: AppSessionRole =
        profile.role === 'admin' ? 'admin' : profile.role === 'staff' ? 'staff' : 'member';
      markSessionUnlocked(profile.username, true, {
        role: mappedRole,
        staffPhone: profile.phone,
        profile: {
          id: profile.id,
          username: profile.username,
          email: profile.gmail,
          fullName: profile.fullName,
          phone: profile.phone,
          role: profile.designationBn,
          areaZone: profile.areaZone,
          bio: profile.bio,
          createdAt: profile.createdAt,
        },
      });
      setAuthSession({
        unlocked: true,
        operatorName: profile.username,
        role: mappedRole,
        staffPhone: profile.phone,
        userId: profile.id,
        fullName: profile.fullName,
        email: profile.gmail,
        accountRole: profile.designationBn,
        areaZone: profile.areaZone,
        bio: profile.bio,
        createdAt: profile.createdAt,
      });

      if (!canProfileAccessTab(profile, activeTab)) {
        const candidateTabs: NavTab[] = [
          'live-olt',
          'customers',
          'overview',
          'cable-auditor',
          'field-staff',
          'sfp-telemetry',
          'my-dashboard',
        ];
        const fallbackTab =
          candidateTabs.find((t) => canProfileAccessTab(profile, t)) || 'my-dashboard';
        setActiveTab(fallbackTab);
      }
    },
    [activeTab]
  );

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
    setShowErpHub(true);
    setSidebarCollapsed(false);
    setRequestedAuthPanel('login');
    setAuthSession((prev) => ({
      unlocked: false,
      operatorName: prev.operatorName,
      role: prev.role,
    }));
    notify(lang === 'bn' ? 'অ্যাপ লগআউট / লক করা হয়েছে।' : 'Session locked.');
  }, [lang, notify]);

  // Monitor Firebase operator session & sync company/team profile records
  useEffect(() => {
    const unsub = onAuthStateChanged(
      auth,
      (user) => {
        setFirebaseUserEmail(user?.email || null);
        if (user) {
          void loadCompanyProfileFromFirestore()
            .then((cloudCompany) => {
              if (cloudCompany) {
                setCompanySettings(cloudCompany);
                saveCompanySettings(cloudCompany);
              }
            })
            .catch(() => undefined);
          void loadTeamProfilesFromFirestore()
            .then((cloudProfiles) => {
              if (cloudProfiles && cloudProfiles.length > 0) {
                setTeamProfiles(cloudProfiles);
                saveTeamProfiles(cloudProfiles);
              }
            })
            .catch(() => undefined);
        }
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
        if (!isReadOnlyRef.current) {
          void saveCompanyProfileToFirestore(companySettings).catch(() => undefined);
          void saveTeamProfilesToFirestore(teamProfiles).catch(() => undefined);
        }
        notify(`Firebase Cloud Sync সক্রিয়: ${count} জন কাস্টমার সিঙ্ক হয়েছে।`);
      }
    } catch (err) {
      notify(`Cloud Sign-In failed: ${formatFirebaseAuthError(err)}`);
    }
  }, [companySettings, teamProfiles, notify]);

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
      const existingIds = new Set(fiberHealthAlertsRef.current.map((a) => a.id));
      const uniqueNew = newlyDetected.filter((a) => !existingIds.has(a.id));
      if (uniqueNew.length > 0) {
        setFiberHealthAlerts((prev) => {
          const prevIds = new Set(prev.map((a) => a.id));
          const toAdd = uniqueNew.filter((a) => !prevIds.has(a.id));
          if (toAdd.length === 0) return prev;
          const merged = [...toAdd, ...prev].slice(0, 30);
          try {
            localStorage.setItem('olt_fiber_health_alerts_v1', JSON.stringify(merged));
          } catch {
            // ignore storage errors
          }
          return merged;
        });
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
      }
    }
  }, [onus, appendSyslog]);

  const handleAcknowledgeFiberAlert = useCallback(
    (alertId: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Fiber Health Alert পরিবর্তন করার অনুমতি নেই।');
        return;
      }
      const target = fiberHealthAlertsRef.current.find((a) => a.id === alertId);
      setFiberHealthAlerts((prev) => {
        const next = prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a));
        try {
          localStorage.setItem('olt_fiber_health_alerts_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (target) {
        void saveFiberHealthAlertToFirestore({ ...target, acknowledged: true }).catch(() => undefined);
      }
      notify('Fiber Health Alert acknowledged.');
    },
    [notify]
  );

  // Automated OLT Hardware Fault & Fiber Cut SMS Alert Sync & Watcher
  useEffect(() => {
    let active = true;
    void fetchOltSmsAlertState().then((res) => {
      if (active && res.ok) {
        setOltSmsAlertConfig(res.config);
        setOltSmsGatewayInfo(res.gateway);
      }
    });
    return () => {
      active = false;
    };
  }, [fieldHubState.staff.length]);

  const handleUpdateOltSmsAlertConfig = useCallback(
    async (
      patch: Partial<
        Pick<
          OltSmsAlertConfig,
          | 'enabled'
          | 'notifyOnFiberCut'
          | 'notifyOnHardwareFault'
          | 'cooldownMinutes'
          | 'includeJoinedStaff'
          | 'staffRoutes'
        >
      >
    ) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: OLT SMS Alert সেটিংস পরিবর্তন করার অনুমতি নেই।');
        return;
      }
      setOltSmsUpdating(true);
      try {
        const res = await updateOltSmsAlertConfig(patch);
        if (res.ok) {
          setOltSmsAlertConfig(res.config);
          setOltSmsGatewayInfo(res.gateway);
          if (typeof patch.enabled === 'boolean') {
            if (patch.enabled) {
              notify(
                res.gateway.configured
                  ? `অটো OLT Fault SMS অ্যালার্ট চালু হয়েছে (${res.gateway.provider})।`
                  : 'অটো OLT Fault SMS অ্যালার্ট চালু হয়েছে (.env-এ SMS Gateway Key যোগ করলে অটো SMS যাবে)।'
              );
            } else {
              notify('অটো OLT Fault SMS অ্যালার্ট বন্ধ করা হয়েছে।');
            }
          }
        } else if (res.error) {
          notify(res.error);
        }
      } finally {
        setOltSmsUpdating(false);
      }
    },
    [notify]
  );

  const handleToggleOltSmsAlerts = useCallback(() => {
    void handleUpdateOltSmsAlertConfig({ enabled: !oltSmsAlertConfig.enabled });
  }, [handleUpdateOltSmsAlertConfig, oltSmsAlertConfig.enabled]);

  const handleSendTestOltSmsAlert = useCallback(async () => {
    setOltSmsUpdating(true);
    try {
      const res = await triggerOltSmsAlert({
        category: 'test',
        faultKey: `test-${Date.now()}`,
        severity: 'info',
        title: `${systemInfo.hostname} OLT SMS Gateway Check`,
        summary: `Test automated fault alert from ${systemInfo.model} (${systemInfo.mgmtIp}).`,
        oltHost: systemInfo.mgmtIp,
        component: 'OLT System',
      });
      if (res.config) setOltSmsAlertConfig(res.config);
      if (res.gateway) setOltSmsGatewayInfo(res.gateway);
      if (res.triggered && res.sms) {
        notify(`টেস্ট SMS সফলভাবে ${res.sms.sentCount} জন স্টাফকে পাঠানো হয়েছে।`);
      } else if (res.entry?.status === 'gateway-unconfigured') {
        notify('.env Secrets-এ SMS_PROVIDER ও SMS_API_KEY যোগ করুন — সার্ভার এন্ডপয়েন্ট প্রস্তুত আছে।');
      } else if (res.entry?.status === 'no-recipients') {
        notify('কোনো স্টাফের মোবাইল নম্বর পাওয়া যায়নি। Field Staff-এ স্টাফ নম্বর যোগ করুন।');
      } else {
        notify(res.sms?.error || res.error || 'টেস্ট SMS পাঠানো যায়নি।');
      }
    } finally {
      setOltSmsUpdating(false);
    }
  }, [notify, systemInfo.hostname, systemInfo.mgmtIp, systemInfo.model]);

  const oltAlertBaselineInitRef = useRef(false);
  const prevLosOnuIdsRef = useRef<Set<string>>(new Set());
  const prevFiberAlertIdsRef = useRef<Set<string>>(new Set());
  const prevAlarmIdsRef = useRef<Set<string>>(new Set());
  const prevHardwareFaultFlagsRef = useRef<{
    powerFault: boolean;
    fanFault: boolean;
    highTemp: boolean;
    downPortIds: Set<string>;
  }>({
    powerFault: false,
    fanFault: false,
    highTemp: false,
    downPortIds: new Set(),
  });

  useEffect(() => {
    const currentLosIds = new Set(onus.filter((o) => o.status === 'LOS').map((o) => o.id));
    const currentFiberAlertIds = new Set(fiberHealthAlerts.map((a) => a.id));
    const currentAlarmIds = new Set(alarms.map((a) => a.id));
    const currentDownPortIds = new Set(
      ports
        .filter((p) => p.adminEnabled && (p.status === 'Down' || p.status === 'Unavailable'))
        .map((p) => p.id)
    );
    const powerFaultNow = systemInfo.powerState === 'Fault';
    const fanFaultNow = systemInfo.fanState === 'Fault';
    const highTempNow = systemInfo.temperatureC >= 65;

    if (!oltAlertBaselineInitRef.current) {
      oltAlertBaselineInitRef.current = true;
      prevLosOnuIdsRef.current = currentLosIds;
      prevFiberAlertIdsRef.current = currentFiberAlertIds;
      prevAlarmIdsRef.current = currentAlarmIds;
      prevHardwareFaultFlagsRef.current = {
        powerFault: powerFaultNow,
        fanFault: fanFaultNow,
        highTemp: highTempNow,
        downPortIds: currentDownPortIds,
      };
      return;
    }

    const pendingPayloads: Array<Parameters<typeof triggerOltSmsAlert>[0]> = [];

    if (oltSmsAlertConfig.enabled && oltSmsAlertConfig.notifyOnFiberCut) {
      for (const alert of fiberHealthAlerts) {
        if (!alert.acknowledged && !prevFiberAlertIdsRef.current.has(alert.id)) {
          pendingPayloads.push({
            category: 'fiber-cut',
            alarmType: 'fiber-cut',
            faultKey: `fiber-${alert.onuId}-${alert.id}`,
            severity: alert.severity,
            title: `${alert.ponPortId} Fiber Alert · ${alert.onuName}`,
            summary: alert.reason,
            oltHost: systemInfo.mgmtIp,
            ponPortId: alert.ponPortId,
            onuName: alert.onuName,
            onuMac: alert.onuMac,
            rxPowerDbm: alert.currentRxDbm <= -34 ? null : alert.currentRxDbm,
            distanceMeters: alert.distanceMeters,
          });
        }
      }

      for (const onu of onus) {
        if (onu.status === 'LOS' && !prevLosOnuIdsRef.current.has(onu.id)) {
          const alreadyFromFiberAlert = pendingPayloads.some(
            (p) => p.category === 'fiber-cut' && p.onuMac === onu.mac
          );
          if (!alreadyFromFiberAlert) {
            pendingPayloads.push({
              category: 'fiber-cut',
              alarmType: 'fiber-cut',
              faultKey: `los-${onu.id}`,
              severity: 'critical',
              title: `${onu.ponPortId} Optical LOS · ${onu.name}`,
              summary: onu.offlineReason || 'Sudden Optical LOS / Fiber Cut detected on OLT.',
              oltHost: onu.oltHost || systemInfo.mgmtIp,
              ponPortId: onu.ponPortId,
              onuName: onu.name,
              onuMac: onu.mac,
              rxPowerDbm: onu.rxPowerDbm,
              distanceMeters: Math.round((onu.distanceKm || 0) * 1000),
            });
          }
        }
      }
    }

    if (oltSmsAlertConfig.enabled && oltSmsAlertConfig.notifyOnHardwareFault) {
      if (powerFaultNow && !prevHardwareFaultFlagsRef.current.powerFault) {
        pendingPayloads.push({
          category: 'hardware-fault',
          alarmType: 'power-fault',
          faultKey: `hw-psu-${systemInfo.hostname}`,
          severity: 'critical',
          title: `${systemInfo.hostname} PSU / Power Fault`,
          summary: 'OLT chassis reported Power Supply Fault.',
          oltHost: systemInfo.mgmtIp,
          component: 'PSU / Power Supply',
        });
      }
      if (fanFaultNow && !prevHardwareFaultFlagsRef.current.fanFault) {
        pendingPayloads.push({
          category: 'hardware-fault',
          alarmType: 'hardware-fault',
          faultKey: `hw-fan-${systemInfo.hostname}`,
          severity: 'critical',
          title: `${systemInfo.hostname} Cooling Fan Fault`,
          summary: 'OLT cooling fan unit fault detected.',
          oltHost: systemInfo.mgmtIp,
          component: 'Cooling Fan Tray',
        });
      }
      if (highTempNow && !prevHardwareFaultFlagsRef.current.highTemp) {
        pendingPayloads.push({
          category: 'hardware-fault',
          alarmType: 'temperature',
          faultKey: `hw-temp-${systemInfo.hostname}`,
          severity: 'warning',
          title: `${systemInfo.hostname} High Chassis Temp (${systemInfo.temperatureC.toFixed(1)}°C)`,
          summary: `OLT temperature exceeded safe threshold (${systemInfo.temperatureC.toFixed(1)}°C).`,
          oltHost: systemInfo.mgmtIp,
          component: 'OLT Thermal Sensor',
        });
      }
      for (const port of ports) {
        if (
          port.adminEnabled &&
          (port.status === 'Down' || port.status === 'Unavailable') &&
          !prevHardwareFaultFlagsRef.current.downPortIds.has(port.id)
        ) {
          pendingPayloads.push({
            category: 'hardware-fault',
            alarmType: 'hardware-fault',
            faultKey: `hw-port-${port.id}-${port.status}`,
            severity: 'critical',
            title: `${port.label} (${port.slotPort}) ${port.status}`,
            summary: `OLT port ${port.label} entered ${port.status} state unexpectedly.`,
            oltHost: systemInfo.mgmtIp,
            ponPortId: port.id,
            component: `${port.group} SFP / Port`,
          });
        }
      }
      for (const alarm of alarms) {
        if (
          !alarm.acknowledged &&
          !prevAlarmIdsRef.current.has(alarm.id) &&
          (alarm.deviceType === 'OLT' || alarm.deviceType === 'FAN' || alarm.deviceType === 'PSU') &&
          (alarm.level === 'Critical' || alarm.level === 'Major')
        ) {
          const alarmText = `${alarm.deviceType} ${alarm.name} ${alarm.details}`;
          const alarmType =
            alarm.deviceType === 'PSU' || /psu|power/i.test(alarmText)
              ? 'power-fault'
              : /temp|thermal/i.test(alarmText)
              ? 'temperature'
              : 'hardware-fault';
          pendingPayloads.push({
            category: 'hardware-fault',
            alarmType,
            faultKey: `hw-alarm-${alarm.id}`,
            severity: alarm.level === 'Critical' ? 'critical' : 'warning',
            title: `${alarm.deviceType} ${alarm.level}: ${alarm.name}`,
            summary: alarm.details,
            oltHost: systemInfo.mgmtIp,
            component: alarm.source || alarm.deviceType,
          });
        }
      }
    }

    prevLosOnuIdsRef.current = currentLosIds;
    prevFiberAlertIdsRef.current = currentFiberAlertIds;
    prevAlarmIdsRef.current = currentAlarmIds;
    prevHardwareFaultFlagsRef.current = {
      powerFault: powerFaultNow,
      fanFault: fanFaultNow,
      highTemp: highTempNow,
      downPortIds: currentDownPortIds,
    };

    if (pendingPayloads.length > 0) {
      void (async () => {
        for (const payload of pendingPayloads.slice(0, 3)) {
          const res = await triggerOltSmsAlert(payload);
          if (res.config) setOltSmsAlertConfig(res.config);
          if (res.gateway) setOltSmsGatewayInfo(res.gateway);
          if (res.triggered && res.sms) {
            notify(`OLT অটো SMS পাঠানো হয়েছে (${res.sms.sentCount} জন স্টাফ): ${payload.title}`);
          }
        }
      })();
    }
  }, [
    alarms,
    fiberHealthAlerts,
    notify,
    oltSmsAlertConfig.enabled,
    oltSmsAlertConfig.notifyOnFiberCut,
    oltSmsAlertConfig.notifyOnHardwareFault,
    onus,
    ports,
    systemInfo.fanState,
    systemInfo.hostname,
    systemInfo.mgmtIp,
    systemInfo.powerState,
    systemInfo.temperatureC,
  ]);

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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Warm Reboot সিডিউল যোগ করার অনুমতি নেই।');
        return;
      }
      persistWarmSchedules([schedule, ...warmRebootSchedules]);
      void saveWarmRebootScheduleToFirestore(schedule).catch(() => undefined);
      appendSyslog(
        'NOTICE',
        'SCHEDULER',
        `Scheduled recurring warm reboot for ${schedule.ponPortId} at ${schedule.windowTime} (${schedule.recurrence}).`
      );
    },
    [warmRebootSchedules, persistWarmSchedules, appendSyslog, notify]
  );

  const handleToggleWarmRebootSchedule = useCallback(
    (id: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Warm Reboot সিডিউল পরিবর্তন করার অনুমতি নেই।');
        return;
      }
      const next = warmRebootSchedules.map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s
      );
      persistWarmSchedules(next);
      const updated = next.find((s) => s.id === id);
      if (updated) void saveWarmRebootScheduleToFirestore(updated).catch(() => undefined);
    },
    [warmRebootSchedules, persistWarmSchedules, notify]
  );

  const handleDeleteWarmRebootSchedule = useCallback(
    (id: string) => {
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Warm Reboot সিডিউল ডিলিট করার অনুমতি নেই।');
        return;
      }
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: Warm Reboot চালানোর অনুমতি নেই।');
        return;
      }
      executePonWarmReboot(ponPortId, false, 'Manual Run');
    },
    [executePonWarmReboot, notify]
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
  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      if (!canProfileAccessTab(activeProfileRef.current, tab)) {
        notify('এই পোর্টালে আপনার প্রবেশের অনুমতি নেই (Admin নির্ধারিত)।');
        return;
      }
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
    },
    [notify]
  );

  useEffect(() => {
    const nextScreen: { kind: 'hub' } | { kind: 'tab'; tab: NavTab } = showErpHub
      ? { kind: 'hub' }
      : { kind: 'tab', tab: activeTab };
    const prevScreen = prevNavScreenRef.current;

    const changed =
      prevScreen.kind !== nextScreen.kind ||
      (prevScreen.kind === 'tab' &&
        nextScreen.kind === 'tab' &&
        prevScreen.tab !== nextScreen.tab);

    if (changed) {
      if (skipNavHistoryPushRef.current) {
        skipNavHistoryPushRef.current = false;
      } else {
        setNavHistory((prev) => {
          const top = prev[prev.length - 1];
          const sameAsTop =
            top &&
            top.kind === prevScreen.kind &&
            (top.kind === 'hub' || (prevScreen.kind === 'tab' && top.tab === prevScreen.tab));
          if (sameAsTop) return prev;
          return [...prev.slice(-29), prevScreen];
        });
      }
      prevNavScreenRef.current = nextScreen;
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (skipNavHistoryPushRef.current) {
      skipNavHistoryPushRef.current = false;
    }
  }, [showErpHub, activeTab]);

  const handleOpenErpHub = useCallback(() => {
    setShowErpHub(true);
    setHubResetToken((t) => t + 1);
    setMobileSidebarOpen(false);
  }, []);

  const handleGoHomeBar = useCallback(() => {
    setClearConfirmOpen(false);
    if (rebootingProgress === null) setRebootModalOpen(false);
    setStoreModalOpen(false);
    setSyncModalOpen(false);
    setWebLinksModalOpen(false);
    setPortInsightsPortId(null);
    setSelectedPortId(null);
    setInspectedLineOnu(null);
    setMobileSidebarOpen(false);

    setHubResetToken((t) => t + 1);
    if (showErpHub) {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    setShowErpHub(true);
  }, [rebootingProgress, showErpHub]);

  const handleGoBack = useCallback(() => {
    if (clearConfirmOpen) {
      setClearConfirmOpen(false);
      return;
    }
    if (rebootModalOpen && rebootingProgress === null) {
      setRebootModalOpen(false);
      return;
    }
    if (storeModalOpen) {
      setStoreModalOpen(false);
      return;
    }
    if (syncModalOpen) {
      setSyncModalOpen(false);
      return;
    }
    if (webLinksModalOpen) {
      setWebLinksModalOpen(false);
      return;
    }
    if (portInsightsPortId !== null) {
      setPortInsightsPortId(null);
      return;
    }
    if (opticalDiagnosticPortId !== null) {
      setOpticalDiagnosticPortId(null);
      return;
    }
    if (selectedPortId !== null) {
      setSelectedPortId(null);
      return;
    }
    if (inspectedLineOnu !== null) {
      setInspectedLineOnu(null);
      return;
    }
    if (mobileSidebarOpen) {
      setMobileSidebarOpen(false);
      return;
    }

    if (navHistory.length > 0) {
      const target = navHistory[navHistory.length - 1];
      skipNavHistoryPushRef.current = true;
      setNavHistory((prev) => prev.slice(0, -1));
      setMobileSidebarOpen(false);
      if (target.kind === 'hub') {
        setShowErpHub(true);
      } else {
        setActiveTab(target.tab);
        setShowErpHub(false);
        try {
          localStorage.setItem('olt_active_tab_v1', target.tab);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (!showErpHub) {
      skipNavHistoryPushRef.current = true;
      setShowErpHub(true);
    }
  }, [
    clearConfirmOpen,
    rebootModalOpen,
    rebootingProgress,
    storeModalOpen,
    syncModalOpen,
    webLinksModalOpen,
    portInsightsPortId,
    opticalDiagnosticPortId,
    selectedPortId,
    inspectedLineOnu,
    mobileSidebarOpen,
    navHistory,
    showErpHub,
  ]);
  const handleToggleSidebarCollapse = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const handleOpenMobileSidebar = useCallback(() => setMobileSidebarOpen(true), []);
  const handleCloseMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  const handleOpenAuthSidebar = useCallback((panel: 'login' | 'forgot' = 'login') => {
    setRequestedAuthPanel(panel);
    setSidebarCollapsed(false);
    setMobileSidebarOpen(true);
  }, []);
  const handleOpenMyDashboard = useCallback(() => {
    setActiveTab('my-dashboard');
    setShowErpHub(false);
    setMobileSidebarOpen(false);
  }, []);
  const handleClearRequestedAuthPanel = useCallback(() => setRequestedAuthPanel(null), []);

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
  const handleOpenSyncModal = useCallback(() => {
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: Sync কনফিগারেশন পরিবর্তন করার অনুমতি নেই।');
      return;
    }
    setSyncModalOpen(true);
  }, [notify]);
  const handleRequestClearAllData = useCallback(() => {
    if (isReadOnlyRef.current) {
      notify('Read-Only মোড: ডেটা মুছে ফেলার অনুমতি নেই।');
      return;
    }
    setClearConfirmOpen(true);
  }, [notify]);
  const handleOpenHomeSystems = useCallback(() => {
    if (!canProfileAccessTab(activeProfileRef.current, 'home-systems')) {
      notify('এই পোর্টালে আপনার প্রবেশের অনুমতি নেই।');
      return;
    }
    setActiveTab('home-systems');
    setShowErpHub(false);
  }, [notify]);
  const handleOpenCustomers = useCallback(() => {
    if (!canProfileAccessTab(activeProfileRef.current, 'customers')) {
      notify('Billing পোর্টালে আপনার প্রবেশের অনুমতি নেই।');
      return;
    }
    setActiveTab('customers');
    setShowErpHub(false);
  }, [notify]);
  const handleOpenDualPortals = useCallback(() => {
    setPortalSection('split');
    setActiveTab('live-olt');
    setShowErpHub(false);
  }, []);
  const handleOpenPortalSection = useCallback(
    (section: PortalSectionKey) => {
      const sectionPermissionMap: Record<PortalSectionKey, PortalPermissionKey | null> = {
        olt: 'olt',
        billing: 'billing',
        auditor: 'fiberAuditor',
        complaints: 'complaints',
        sfp: 'sfp',
        other: 'otherPortals',
        split: null,
      };
      const requiredPerm = sectionPermissionMap[section];
      if (requiredPerm && !canProfileAccessPortal(activeProfileRef.current, requiredPerm)) {
        notify('এই পোর্টালে আপনার প্রবেশের অনুমতি নেই (Admin নির্ধারিত)।');
        return;
      }
      setPortalSection(section);
      setActiveTab('live-olt');
      setShowErpHub(false);
      setMobileSidebarOpen(false);
      try {
        localStorage.setItem('olt_active_tab_v1', 'live-olt');
      } catch {
        // ignore
      }
    },
    [notify]
  );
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
  const handleOpenOpticalHealthDiagnostic = useCallback((portId: string) => {
    setOpticalDiagnosticPortId(portId);
  }, []);
  const handleToggleLegendStatus = useCallback(
    (status: PortStatus | null) => setHighlightedStatus(status),
    []
  );
  const handleNavigateToOnus = useCallback((filter?: OnuStatus | 'All' | 'Active' | 'Alarm') => {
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: MAC মিসম্যাচ পরিবর্তন করার অনুমতি নেই।');
        return;
      }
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
  const handleOpenCustomerFiberMap = useCallback((onuId: string) => {
    setAuditOnuId(onuId);
    setDeploymentSubTab('customer-fiber-map');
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
      if (isReadOnlyRef.current) {
        notify('Read-Only মোড: নতুন টাস্ক পাঠানোর অনুমতি নেই।');
        return;
      }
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
          isAdmin={false}
          companyName={companySettings.companyName}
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

  return (
    <div className="min-h-screen bg-[#060A14] text-slate-100 flex overflow-x-hidden">
      <ErpSidebar
        lang={lang}
        hostname={systemInfo.hostname}
        mgmtIp={systemInfo.mgmtIp}
        oltPortalUrl={oltPortalUrl}
        authSession={authSession}
        activeTab={activeTab}
        showErpHub={showErpHub}
        onOpenErpHub={handleOpenErpHub}
        onSelectTab={handleSelectTab}
        bandwidthAlertCount={bandwidthAlertSummary.count}
        pendingFieldTaskCount={pendingFieldTaskCount}
        pendingAuthorizationCount={discoveredOnus.length}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={handleCloseMobileSidebar}
        requestedPanel={requestedAuthPanel}
        onClearRequestedPanel={handleClearRequestedAuthPanel}
        onLoginSuccess={handleLoginSuccess}
        onLockApp={handleLockApp}
        onOpenMyDashboard={handleOpenMyDashboard}
        activeProfile={activeProfile}
        onOpenProfileSettings={() => handleOpenProfileSettings('my-profile')}
      />

      <div className="flex-1 min-w-0 flex flex-col pb-28 lg:pb-16">
        {/* Persistent Company Branding Top Bar (Visible Across All Screens; Editable Only by Admin) */}
        <div
          aria-label="Company information banner"
          className="relative z-40 bg-[#060A14] border-b border-slate-800/80 px-3 sm:px-6 py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={companySettings.logoDataUrl || '/icon-192.png'}
                alt={`${companySettings.companyName} logo`}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = '1';
                    img.src = '/icon-192.png';
                  }
                }}
                className="w-9 h-9 rounded-xl object-cover border border-cyan-500/45 bg-[#080D1A] shrink-0"
              />
              <div className="min-w-0 group/director relative">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-display text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                    {companySettings.companyName}
                  </span>
                  <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span
                    tabIndex={0}
                    aria-describedby="director-contact-status-tooltip"
                    aria-label={`পরিচালক: ${companySettings.directorName}`}
                    className="director-green-glow-pulse inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-400/50 ring-1 ring-emerald-400/25 text-[11.5px] font-semibold text-emerald-300 truncate cursor-help transition-all duration-300 hover:bg-emerald-500/18 hover:border-emerald-300/80 hover:ring-emerald-400/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                      <span className="director-ping-dot absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                    </span>
                    <span className="truncate">পরিচালক: {companySettings.directorName}</span>
                  </span>
                  <select
                    value={directorPulseSpeed}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'fast' || val === 'normal' || val === 'slow' || val === 'off') {
                        setDirectorPulseSpeed(val);
                      }
                    }}
                    aria-label="Director glow pulse speed"
                    title={
                      lang === 'bn'
                        ? 'গ্রিন গ্লো পালস স্পিড পরিবর্তন করুন'
                        : 'Adjust director green glow pulsing frequency'
                    }
                    className="h-[22px] pl-1.5 pr-1 rounded-full bg-[#080D1A] border border-emerald-500/35 text-[10.5px] font-mono font-medium text-emerald-300 hover:border-emerald-400/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer shrink-0 transition-colors"
                  >
                    <option value="fast" className="bg-[#0D1426] text-slate-100">
                      Fast (1.2s)
                    </option>
                    <option value="normal" className="bg-[#0D1426] text-slate-100">
                      Normal (2.8s)
                    </option>
                    <option value="slow" className="bg-[#0D1426] text-slate-100">
                      Slow (5.2s)
                    </option>
                    <option value="off" className="bg-[#0D1426] text-slate-100">
                      Pulse Off
                    </option>
                  </select>
                  {(() => {
                    const sec = Math.max(0, Math.floor(systemInfo.uptimeSeconds || 0));
                    const d = Math.floor(sec / 86400);
                    const h = Math.floor((sec % 86400) / 3600);
                    const m = Math.floor((sec % 3600) / 60);
                    const s = sec % 60;
                    const pad = (n: number) => String(n).padStart(2, '0');
                    const uptimeText =
                      sec > 0 ? `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s` : 'Starting';

                    const pingColorClass =
                      headerPing.status === 'offline'
                        ? 'text-rose-300'
                        : headerPing.status === 'degraded' || (headerPing.ms !== null && headerPing.ms >= 100)
                        ? 'text-amber-300'
                        : headerPing.status === 'checking'
                        ? 'text-slate-400'
                        : 'text-emerald-300';
                    const pingDotClass =
                      headerPing.status === 'offline'
                        ? 'bg-rose-400'
                        : headerPing.status === 'degraded' || (headerPing.ms !== null && headerPing.ms >= 100)
                        ? 'bg-amber-400'
                        : headerPing.status === 'checking'
                        ? 'bg-slate-400'
                        : 'bg-emerald-400';
                    const pingLabel =
                      headerPing.status === 'offline'
                        ? 'Offline'
                        : headerPing.ms !== null
                        ? `${headerPing.ms} ms`
                        : '...';

                    return (
                      <>
                        <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                          ·
                        </span>
                        <span
                          title={
                            headerPing.status === 'offline'
                              ? 'Server ping unreachable'
                              : `Live server round-trip latency: ${pingLabel}`
                          }
                          className={`inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums whitespace-nowrap ${pingColorClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${pingDotClass}`} aria-hidden="true" />
                          <span>{pingLabel}</span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          title={`Active system uptime (${systemInfo.hostname})`}
                          className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-cyan-300 whitespace-nowrap"
                        >
                          <span className="text-slate-400 font-sans text-[10.5px]">Up</span>
                          <span>{uptimeText}</span>
                        </span>
                      </>
                    );
                  })()}
                  {isReadOnlyProfile && (
                    <>
                      <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Read-Only &amp; Search Mode</span>
                      </span>
                    </>
                  )}
                </div>
                <div
                  tabIndex={0}
                  aria-describedby="director-contact-status-tooltip"
                  className="director-green-glow-pulse inline-flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-300 mt-1 px-2.5 py-0.5 rounded-lg bg-emerald-500/[0.07] border border-emerald-500/35 ring-1 ring-emerald-400/20 max-w-full cursor-help transition-all duration-300 hover:border-emerald-400/70 hover:ring-emerald-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  {companySettings.address && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[260px]">
                      <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">{companySettings.address}</span>
                    </span>
                  )}
                  {companySettings.address && (companySettings.mobile || companySettings.gmail) && (
                    <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {companySettings.mobile && (
                    <a
                      href={`tel:${companySettings.mobile}`}
                      className="inline-flex items-center gap-1 hover:text-emerald-300 font-mono tabular-nums whitespace-nowrap transition-colors"
                    >
                      <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>{companySettings.mobile}</span>
                    </a>
                  )}
                  {companySettings.mobile && companySettings.gmail && (
                    <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {companySettings.gmail && (
                    <a
                      href={`mailto:${companySettings.gmail}`}
                      className="inline-flex items-center gap-1 hover:text-emerald-300 truncate transition-colors"
                    >
                      <Mail className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">{companySettings.gmail}</span>
                    </a>
                  )}
                </div>

                {/* Hover & Focus Expanded Telemetry Summary Tooltip for Director & Contact Badge */}
                {(() => {
                  const onlineOnuList = onus.filter((o) => o.status === 'Online');
                  const onlineOnuCount = onlineOnuList.length;
                  const losOrOfflineCount = onus.filter(
                    (o) => o.status === 'LOS' || o.status === 'Offline' || o.status === 'Dying Gasp'
                  ).length;
                  const weakRxCount = onus.filter(
                    (o) => o.status === 'Online' && o.rxPowerDbm !== null && o.rxPowerDbm <= -23
                  ).length;
                  const rxSamples = onlineOnuList
                    .map((o) => o.rxPowerDbm)
                    .filter((v): v is number => v !== null && Number.isFinite(v));
                  const avgRxDbm =
                    rxSamples.length > 0
                      ? (rxSamples.reduce((s, v) => s + v, 0) / rxSamples.length).toFixed(1)
                      : null;
                  const ponPortsList = ports.filter((p) => p.group === 'PON');
                  const ponUpCount = ponPortsList.filter((p) => p.status === 'Up').length;
                  const ponDownMbps = ponPortsList.reduce((s, p) => s + (Number(p.rxMbps) || 0), 0);
                  const ponUpMbps = ponPortsList.reduce((s, p) => s + (Number(p.txMbps) || 0), 0);
                  const totalDownMbps =
                    ponDownMbps > 0
                      ? ponDownMbps
                      : onus.reduce((s, o) => s + (Number(o.rxMbps) || 0), 0);
                  const totalUpMbps =
                    ponUpMbps > 0
                      ? ponUpMbps
                      : onus.reduce((s, o) => s + (Number(o.txMbps) || 0), 0);
                  const activeTrafficCount = onus.filter((o) => o.trafficActive).length;
                  const dueOrSuspendedCount = customers.filter(
                    (c) => c.billingStatus === 'Due' || c.billingStatus === 'Suspended'
                  ).length;
                  const unackedAlarmsCount = alarms.filter((a) => !a.acknowledged).length;

                  const oltStatusText = autoSyncing
                    ? 'Syncing...'
                    : autoSyncConfig.lastOltStatus === 'ok'
                    ? 'Connected'
                    : autoSyncConfig.lastOltStatus === 'blocked'
                    ? 'Blocked'
                    : autoSyncConfig.lastOltStatus === 'auth-error'
                    ? 'Auth Error'
                    : livePolling
                    ? 'Live Poll'
                    : 'Standby';
                  const oltHealthy =
                    autoSyncConfig.lastOltStatus === 'ok' ||
                    (autoSyncConfig.lastOltStatus !== 'blocked' &&
                      autoSyncConfig.lastOltStatus !== 'auth-error' &&
                      livePolling);
                  const billingStatusText = autoSyncing
                    ? 'Syncing...'
                    : autoSyncConfig.lastBillingStatus === 'ok'
                    ? 'Synced'
                    : autoSyncConfig.lastBillingStatus === '2fa'
                    ? '2FA Needed'
                    : autoSyncConfig.lastBillingStatus === 'auth-error'
                    ? 'Auth Error'
                    : autoSyncConfig.enabled
                    ? `Auto ${autoSyncConfig.intervalSec}s`
                    : 'Standby';
                  const billingHealthy =
                    autoSyncConfig.lastBillingStatus === 'ok' ||
                    (autoSyncConfig.lastBillingStatus !== '2fa' &&
                      autoSyncConfig.lastBillingStatus !== 'auth-error' &&
                      autoSyncConfig.enabled);
                  const lastSyncLabel = autoSyncConfig.lastSyncedAt
                    ? new Date(autoSyncConfig.lastSyncedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : livePolling
                    ? 'Live'
                    : 'Manual';
                  const isLiveOnline =
                    autoSyncing || livePolling || autoSyncConfig.lastOltStatus === 'ok';

                  return (
                    <div
                      id="director-contact-status-tooltip"
                      role="tooltip"
                      className="director-telemetry-tooltip pointer-events-none opacity-0 translate-y-1.5 scale-[0.98] group-hover/director:opacity-100 group-hover/director:translate-y-0 group-hover/director:scale-100 group-focus-within/director:opacity-100 group-focus-within/director:translate-y-0 group-focus-within/director:scale-100 absolute left-0 top-full mt-2 z-50 w-80 sm:w-[410px] max-w-[calc(100vw-2rem)] rounded-xl bg-[#0D1426] border border-emerald-400/50 ring-1 ring-emerald-400/20 shadow-[0_18px_40px_-12px_rgba(16,185,129,0.5)] p-3.5 text-left before:content-[''] before:absolute before:-top-2.5 before:left-0 before:right-0 before:h-3"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-800">
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-bold text-white truncate">
                            {companySettings.companyName}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {systemInfo.model} · {systemInfo.hostname} ({systemInfo.mgmtIp})
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono font-semibold shrink-0 ${
                            autoSyncing
                              ? 'bg-cyan-500/10 border-cyan-400/40 text-cyan-300'
                              : isLiveOnline
                              ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-300'
                              : 'bg-amber-500/10 border-amber-400/40 text-amber-300'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                              autoSyncing
                                ? 'bg-cyan-400'
                                : isLiveOnline
                                ? 'bg-emerald-400'
                                : 'bg-amber-400'
                            }`}
                          />
                          <span>
                            {autoSyncing
                              ? 'SYNCING'
                              : isLiveOnline
                              ? 'LIVE ONLINE'
                              : 'STANDBY'}
                          </span>
                        </span>
                      </div>

                      <div className="space-y-1 text-[11px] text-slate-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400">পরিচালক:</span>
                          <span className="font-semibold text-emerald-300 truncate">
                            {companySettings.directorName}
                          </span>
                        </div>
                        {companySettings.address && (
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-slate-400 shrink-0">ঠিকানা:</span>
                            <span className="text-right text-slate-200">
                              {companySettings.address}
                            </span>
                          </div>
                        )}
                        {companySettings.mobile && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">মোবাইল:</span>
                            <span className="font-mono tabular-nums text-emerald-200">
                              {companySettings.mobile}
                            </span>
                          </div>
                        )}
                        {companySettings.gmail && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">ইমেইল:</span>
                            <span className="text-sky-300 truncate">{companySettings.gmail}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-800/90 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90">
                            Expanded Live Telemetry Summary
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                            {(() => {
                              const sec = Math.max(0, Math.floor(systemInfo.uptimeSeconds || 0));
                              const d = Math.floor(sec / 86400);
                              const h = Math.floor((sec % 86400) / 3600);
                              const m = Math.floor((sec % 3600) / 60);
                              return sec > 0 ? `Up ${d}d ${h}h ${m}m` : 'Live Uptime';
                            })()}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                          <div className="rounded-lg bg-[#080D1A] border border-slate-800/90 px-2 py-1.5">
                            <div className="text-slate-400 text-[9.5px]">OLT Link &amp; Chassis</div>
                            <div
                              className={`font-semibold truncate ${
                                autoSyncing
                                  ? 'text-cyan-300'
                                  : oltHealthy
                                  ? 'text-emerald-300'
                                  : 'text-amber-300'
                              }`}
                            >
                              {oltStatusText} · {systemInfo.temperatureC}°C
                            </div>
                            <div className="text-[9.5px] font-mono text-slate-400 tabular-nums truncate">
                              CPU {systemInfo.cpuPercent}% · RAM {systemInfo.memoryPercent}%
                            </div>
                          </div>

                          <div className="rounded-lg bg-[#080D1A] border border-slate-800/90 px-2 py-1.5">
                            <div className="text-slate-400 text-[9.5px]">PON Traffic &amp; Ports</div>
                            <div className="font-mono tabular-nums font-semibold text-cyan-300 truncate">
                              ↓{totalDownMbps.toFixed(0)} / ↑{totalUpMbps.toFixed(0)} Mbps
                            </div>
                            <div className="text-[9.5px] font-mono text-slate-400 tabular-nums truncate">
                              PON Up {ponUpCount}/{ponPortsList.length} · {activeTrafficCount} Active
                            </div>
                          </div>

                          <div className="rounded-lg bg-[#080D1A] border border-slate-800/90 px-2 py-1.5">
                            <div className="text-slate-400 text-[9.5px]">Optical Signal Health</div>
                            <div className="font-mono tabular-nums font-semibold text-slate-200 truncate">
                              <span className="text-emerald-300">{onlineOnuCount} On</span> ·{' '}
                              <span className={weakRxCount > 0 ? 'text-amber-300' : 'text-slate-300'}>
                                {weakRxCount} Weak
                              </span>{' '}
                              ·{' '}
                              <span className={losOrOfflineCount > 0 ? 'text-rose-300' : 'text-slate-400'}>
                                {losOrOfflineCount} Off
                              </span>
                            </div>
                            <div className="text-[9.5px] font-mono text-slate-400 tabular-nums truncate">
                              {avgRxDbm !== null ? `Avg Rx: ${avgRxDbm} dBm` : 'Rx: No Signal'} ·{' '}
                              {discoveredOnus.length} Unauth
                            </div>
                          </div>

                          <div className="rounded-lg bg-[#080D1A] border border-slate-800/90 px-2 py-1.5">
                            <div className="text-slate-400 text-[9.5px]">Billing, Field &amp; Cloud</div>
                            <div
                              className={`font-semibold truncate ${
                                autoSyncing
                                  ? 'text-cyan-300'
                                  : billingHealthy
                                  ? 'text-emerald-300'
                                  : 'text-slate-300'
                              }`}
                            >
                              {billingStatusText} · {customers.length} Cust
                            </div>
                            <div className="text-[9.5px] font-mono text-slate-400 tabular-nums truncate">
                              {dueOrSuspendedCount} Due · {pendingFieldTaskCount} Jobs ·{' '}
                              {unackedAlarmsCount} Alm
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 px-0.5 pt-0.5">
                          <span>
                            Storage:{' '}
                            <strong className={firebaseUserEmail ? 'text-emerald-300' : 'text-sky-300'}>
                              {firebaseUserEmail ? 'Cloud Synced' : 'Local Workspace'}
                            </strong>
                          </span>
                          <span className="tabular-nums">
                            Last Sync: {lastSyncLabel}
                            {bandwidthAlertSummary.count > 0
                              ? ` · ${bandwidthAlertSummary.count} BW Alert`
                              : ''}
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-800/80 space-y-2 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 font-medium">Tooltip Speed</span>
                          <div className="inline-flex items-center rounded-md bg-[#080D1A] border border-slate-700/80 p-0.5">
                            {(
                              [
                                { id: 'snappy', label: 'Snappy', delayMs: 40, durationMs: 140 },
                                { id: 'smooth', label: 'Smooth', delayMs: 220, durationMs: 360 },
                              ] as const
                            ).map((preset) => {
                              const isActive =
                                directorTooltipTiming.delayMs === preset.delayMs &&
                                directorTooltipTiming.durationMs === preset.durationMs;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() =>
                                    setDirectorTooltipTiming({
                                      delayMs: preset.delayMs,
                                      durationMs: preset.durationMs,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                                    isActive
                                      ? preset.id === 'snappy'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                                        : 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="space-y-1 text-slate-400">
                            <span className="flex items-center justify-between font-mono tabular-nums">
                              <span className="font-sans">Hover Delay</span>
                              <span className="text-emerald-300">{directorTooltipTiming.delayMs}ms</span>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={800}
                              step={20}
                              value={directorTooltipTiming.delayMs}
                              onChange={(e) =>
                                setDirectorTooltipTiming((prev) => ({
                                  ...prev,
                                  delayMs: Number(e.target.value),
                                }))
                              }
                              aria-label="Tooltip hover delay in milliseconds"
                              className="w-full h-1.5 rounded-lg bg-slate-800 accent-emerald-400 cursor-pointer"
                            />
                          </label>
                          <label className="space-y-1 text-slate-400">
                            <span className="flex items-center justify-between font-mono tabular-nums">
                              <span className="font-sans">Transition</span>
                              <span className="text-cyan-300">{directorTooltipTiming.durationMs}ms</span>
                            </span>
                            <input
                              type="range"
                              min={100}
                              max={700}
                              step={20}
                              value={directorTooltipTiming.durationMs}
                              onChange={(e) =>
                                setDirectorTooltipTiming((prev) => ({
                                  ...prev,
                                  durationMs: Number(e.target.value),
                                }))
                              }
                              aria-label="Tooltip transition duration in milliseconds"
                              className="w-full h-1.5 rounded-lg bg-slate-800 accent-cyan-400 cursor-pointer"
                            />
                          </label>
                        </div>
                      </div>

                      <p className="mt-2 pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-400">
                        কল করতে মোবাইল নম্বরে বা ইমেইল করতে ঠিকানায় ক্লিক করুন।
                      </p>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex items-center rounded-lg overflow-hidden border border-slate-700/80 bg-[#0F172A]">
                <button
                  type="button"
                  onClick={() => {
                    const next = !livePolling;
                    handleToggleLivePolling();
                    notify(
                      next
                        ? lang === 'bn'
                          ? 'লাইভ পোলিং চালু করা হয়েছে।'
                          : 'Live polling mode enabled.'
                        : lang === 'bn'
                        ? 'ম্যানুয়াল রিফ্রেশ মোড চালু করা হয়েছে।'
                        : 'Manual refresh mode enabled.'
                    );
                  }}
                  aria-pressed={livePolling}
                  title={
                    livePolling
                      ? lang === 'bn'
                        ? 'ম্যানুয়াল রিফ্রেশ মোডে যেতে ক্লিক করুন'
                        : 'Switch to manual refresh mode'
                      : lang === 'bn'
                      ? 'লাইভ পোলিং চালু করতে ক্লিক করুন'
                      : 'Switch to live polling mode'
                  }
                  className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ${
                    livePolling
                      ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 focus-visible:ring-emerald-400'
                      : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 focus-visible:ring-amber-400'
                  }`}
                >
                  {livePolling ? (
                    <>
                      <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-400" />
                      </span>
                      <Radio className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'লাইভ' : 'Live Poll'}</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{lang === 'bn' ? 'ম্যানুয়াল' : 'Manual'}</span>
                    </>
                  )}
                </button>
                {!livePolling && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualSyncTick((t) => t + 1);
                      notify(
                        lang === 'bn'
                          ? 'ডেটা রিফ্রেশ করা হচ্ছে...'
                          : 'Manual refresh triggered.'
                      );
                    }}
                    disabled={autoSyncing}
                    title={lang === 'bn' ? 'এখনই রিফ্রেশ করুন' : 'Refresh now'}
                    aria-label={lang === 'bn' ? 'এখনই রিফ্রেশ করুন' : 'Refresh now'}
                    className="min-h-[34px] px-2 py-1 border-l border-slate-700/80 text-slate-300 hover:text-cyan-300 hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${autoSyncing ? 'animate-spin text-cyan-300' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setStoreModalOpen(true)}
                title="Open Dip Bhola Network C-Data App Store & Install"
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-cyan-500/40 text-[11px] font-semibold text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <img
                  src="/icon-192.png"
                  alt="App icon"
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 rounded object-cover"
                />
                <Smartphone className="w-3 h-3 text-cyan-400 hidden sm:inline" />
                <span>Apps · Play Store</span>
              </button>

              {isAdminProfile && (
                <button
                  type="button"
                  onClick={() => handleOpenProfileSettings('company-info')}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-semibold text-slate-200 hover:text-cyan-300 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                >
                  <Pencil className="w-3 h-3 text-cyan-400" />
                  <span className="hidden sm:inline">Edit Company</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Responsive 3-Zone Top Header */}
        <header className="sticky top-0 z-30 min-h-[56px] py-1.5 bg-[#080D1A]/90 backdrop-blur-xl border-b border-slate-800/80 px-3 sm:px-6 flex items-center justify-between gap-2 lg:gap-4">
          {/* Zone 1: Mobile Drawer Toggle & Contextual Breadcrumb / Title */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0 sm:shrink">
            <button
              type="button"
              onClick={handleOpenMobileSidebar}
              aria-label={lang === 'bn' ? 'নেভিগেশন মেনু খুলুন' : 'Open navigation menu'}
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 hover:text-white cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Menu className="w-5 h-5" />
            </button>

            {showErpHub ? (
              <button
                type="button"
                onClick={handleOpenErpHub}
                className="font-display text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <span className="sm:hidden">ERP Hub</span>
                <span className="hidden sm:inline">ERP OLT SYSTEM</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <button
                  type="button"
                  onClick={handleOpenErpHub}
                  className="hidden sm:inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-sky-300 cursor-pointer whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-sky-400" />
                  <span>{lang === 'bn' ? 'ERP হাব' : 'ERP Hub'}</span>
                </button>
                <span className="hidden lg:inline text-slate-600 text-xs" aria-hidden="true">
                  /
                </span>
                <span className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate">
                  {getErpNavLabel(activeTab, lang)}
                </span>
              </div>
            )}
          </div>

          {/* Zone 2: Tablet & Desktop Quick Navigation Links (RBAC filtered, scrollable on medium screens) */}
          <nav
            aria-label="Primary quick navigation"
            className="hidden md:flex items-center gap-3.5 xl:gap-5 text-xs font-medium text-slate-400 overflow-x-auto max-w-[42vw] xl:max-w-none"
          >
            {(
              [
                { id: 'overview', en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
                { id: 'onu', en: 'ONUs', bn: 'ONU' },
                { id: 'customers', en: 'Customers', bn: 'কাস্টমার' },
                { id: 'power-loss-portal', en: 'Loss ≤-23', bn: 'লস ≤-২৩' },
                { id: 'bandwidth', en: 'Bandwidth', bn: 'ব্যান্ডউইথ' },
                { id: 'sfp-telemetry', en: 'SFP Uplinks', bn: 'SFP' },
                { id: 'deployment', en: 'Deployment', bn: 'ডিপ্লয়মেন্ট' },
              ] as const
            )
              .filter((item) => canProfileAccessTab(activeProfile, item.id))
              .map((item) => {
                const isActive = !showErpHub && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`min-h-[36px] py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                      isActive
                        ? 'border-sky-400 text-white font-semibold'
                        : 'border-transparent hover:text-white hover:border-slate-600'
                    }`}
                  >
                    {lang === 'bn' ? item.bn : item.en}
                  </button>
                );
              })}
          </nav>

          {/* Zone 3: Active Profile + Profile Settings + Theme Toggle + Sync OLT */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenProfileSettings('my-profile')}
              title={`${activeProfile.fullName} — ${activeProfile.designationBn}`}
              className="flex items-center gap-2 min-w-0 rounded-xl px-1 sm:px-1.5 py-1 hover:bg-white/[0.04] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            >
              <div className="relative shrink-0">
                {activeProfile.avatarDataUrl ? (
                  <img
                    src={activeProfile.avatarDataUrl}
                    alt={activeProfile.fullName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover ring-2 ring-[#00D4FF]"
                  />
                ) : (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#0F172A] ring-2 ring-[#00D4FF] flex items-center justify-center text-xs font-bold text-[#00D4FF]">
                    {(activeProfile.fullName || 'AD').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-sidebar)]"
                />
              </div>
              <div className="hidden sm:block text-left leading-tight min-w-0 max-w-[145px]">
                <div className="text-xs font-semibold text-white truncate">
                  {activeProfile.fullName}
                </div>
                <div className="text-[10.5px] font-medium text-cyan-300 truncate">
                  {activeProfile.designationBn}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleOpenProfileSettings('my-profile')}
              className="min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-bold bg-[#00D4FF] hover:bg-[#3CE0FF] text-[#05101F] shadow-[0_0_14px_rgba(0,212,255,0.28)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <span className="sm:hidden">প্রোফাইল</span>
              <span className="hidden sm:inline">প্রোফাইল সেটিংস</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-sky-400" />}
            </button>

            {!isReadOnlyProfile && (
              <button
                type="button"
                onClick={handleOpenSyncModal}
                className="hidden sm:inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {lang === 'bn' ? 'সিঙ্ক OLT' : 'Sync OLT'}
              </button>
            )}
          </div>
        </header>

        <UplinkSfpBar
          ports={ports}
          ponHistory={ponTrafficHistory}
          oltPortalUrl={oltPortalUrl}
          lang={lang}
          isDemoMode={datasetState === 'demo'}
          autoSyncIntervalSec={autoSyncConfig.intervalSec}
          onSyncPorts={applyPortUpdates}
          onUpdatePort={handleUpdatePort}
          onOpenPortInsights={handleOpenPortInsights}
          onOpenSfpDisplay={() => handleSelectTab('sfp-telemetry')}
          activeOnuCount={onus.filter((o) => o.active).length}
          offlineOnuCount={onus.filter((o) => o.status !== 'Online').length}
          totalOnuCount={onus.length}
          activeOnuFilter={!showErpHub && activeTab === 'onu' ? onuFilter : null}
          onQuickFilterOnus={
            canProfileAccessTab(activeProfile, 'onu')
              ? (filter) => handleNavigateToOnus(filter)
              : undefined
          }
          chassisHealth={{
            temperatureC: systemInfo.temperatureC,
            cpuPercent: systemInfo.cpuPercent,
            memoryPercent: systemInfo.memoryPercent,
            powerState: systemInfo.powerState,
            fanState: systemInfo.fanState,
            activeAlarmCount: alarms.filter((a) => !a.acknowledged).length,
            ponUpCount: ports.filter((p) => p.group === 'PON' && p.status === 'Up').length,
            ponTotalCount: ports.filter((p) => p.group === 'PON').length,
          }}
          onOpenChassisHealth={
            canProfileAccessTab(activeProfile, 'overview')
              ? () => handleSelectTab('overview')
              : undefined
          }
        />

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
              onToggleLang={handleToggleLang}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              selectedTab={activeTab}
              onSelectSystem={handleSelectTab}
              hubResetToken={hubResetToken}
              hostname={systemInfo.hostname}
              mgmtIp={systemInfo.mgmtIp}
              model={systemInfo.model}
              firmwareVersion={systemInfo.firmwareVersion}
              oltPortalUrl={oltPortalUrl}
              primaryCustomerUrl={primaryCustomerUrl}
              bandwidthAlertCount={bandwidthAlertSummary.count}
              bandwidthAlertTitle={bandwidthAlertSummary.title}
              pendingFieldTaskCount={pendingFieldTaskCount}
              pendingAuthorizationCount={discoveredOnus.length}
              onlineOnuCount={onus.filter((o) => o.status === 'Online').length}
              totalOnuCount={onus.length}
              customerCount={customers.length}
              rxTrafficMbps={
                trafficSeries.length > 0
                  ? trafficSeries[trafficSeries.length - 1].rxMbps
                  : ports.filter((p) => p.group === 'PON').reduce((sum, p) => sum + p.rxMbps, 0)
              }
              txTrafficMbps={
                trafficSeries.length > 0
                  ? trafficSeries[trafficSeries.length - 1].txMbps
                  : ports.filter((p) => p.group === 'PON').reduce((sum, p) => sum + p.txMbps, 0)
              }
              temperatureC={systemInfo.temperatureC}
              unsavedChanges={unsavedChanges}
              onSaveConfig={handleSaveConfig}
              livePolling={livePolling}
              onToggleLivePolling={handleToggleLivePolling}
              autoSyncEnabled={autoSyncConfig.enabled}
              autoSyncIntervalSec={autoSyncConfig.intervalSec}
              autoSyncing={autoSyncing}
              autoSyncConfig={autoSyncConfig}
              onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
              onOpenSyncModal={handleOpenSyncModal}
              firebaseUserEmail={firebaseUserEmail}
              onSignInFirebase={handleSignInFirebase}
              onSignOutFirebase={handleSignOutFirebase}
              onOpenFiberAudit={handleOpenFirstFiberAudit}
              onOpenTopologyMap={handleOpenTopologyMap}
              onOpenCableRoutes={handleOpenCableRoutes}
              onOpenSplitters={handleOpenSplitters}
              onOpenDriveBackup={handleOpenDriveBackup}
              onOpenWebLinks={handleOpenWebLinks}
              onOpenRebootModal={handleOpenRebootModal}
              authSession={authSession}
              onOpenAuthSidebar={handleOpenAuthSidebar}
              oltSmsAlertsEnabled={oltSmsAlertConfig.enabled}
              oltSmsGatewayConfigured={oltSmsGatewayInfo.configured}
              oltSmsGatewayProvider={oltSmsGatewayInfo.provider}
              oltSmsStaffCount={oltSmsGatewayInfo.staffRecipientCount}
              oltSmsUpdating={oltSmsUpdating}
              onToggleOltSmsAlerts={handleToggleOltSmsAlerts}
              ports={ports}
              onus={onus}
              customers={customers}
              thresholds={ponThresholds}
              billingSummary={billingSummary}
              alarms={alarms}
              fiberHealthAlerts={fiberHealthAlerts}
              fieldTasks={fieldHubState.tasks}
              onOpenPortalSection={handleOpenPortalSection}
              activeProfile={activeProfile}
              readOnly={isReadOnlyProfile}
            />
          ) : (
            <>
              <Suspense
                fallback={
                  <div className="rounded-xl bg-[#0D1426] border border-cyan-500/25 p-8 text-center text-xs font-mono text-cyan-300">
                    Loading workspace module...
                  </div>
                }
              >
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
                    onUpdateCustomer={handleUpdateCustomer}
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
                    readOnly={isReadOnlyProfile}
                    canViewFinancials={canViewFinancials}
                  />
                )}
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
              vlans={vlans}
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
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              ponHistory={ponTrafficHistory}
              thresholds={ponThresholds}
              livePolling={livePolling}
              oltPortalUrl={oltPortalUrl}
              isDemoMode={datasetState === 'demo'}
              onToggleLivePolling={() => setLivePolling((p) => !p)}
              onUpdatePort={handleUpdatePort}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onOpenPortInsights={handleOpenPortInsights}
              onOpenOpticalHealthDiagnostic={handleOpenOpticalHealthDiagnostic}
              onNotify={notify}
              readOnly={isReadOnlyProfile}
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
              readOnly={isReadOnlyProfile}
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
              onOpenCustomerFiberMap={handleOpenCustomerFiberMap}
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
              readOnly={isReadOnlyProfile}
              canViewFinancials={canViewFinancials}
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
              alarms={alarms}
              fiberHealthAlerts={fiberHealthAlerts}
              customers={customers}
              thresholds={ponThresholds}
              autoSyncing={autoSyncing}
              onTriggerOltSync={() => setManualSyncTick((t) => t + 1)}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onUpdateCustomer={handleUpdateCustomer}
              onNotify={notify}
              oltSmsAlertConfig={oltSmsAlertConfig}
              oltSmsGatewayInfo={oltSmsGatewayInfo}
              oltSmsUpdating={oltSmsUpdating}
              onUpdateOltSmsAlertConfig={handleUpdateOltSmsAlertConfig}
              onSendTestOltSmsAlert={handleSendTestOltSmsAlert}
              readOnly={isReadOnlyProfile}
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
              readOnly={isReadOnlyProfile}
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
              readOnly={isReadOnlyProfile}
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
              onRefreshTelemetry={() => {
                if (autoSyncConfig.enabled && autoSyncConfig.oltUrl) {
                  setManualSyncTick((t) => t + 1);
                }
              }}
              onNotify={notify}
              readOnly={isReadOnlyProfile}
            />
          )}

          {activeTab === 'power-loss-portal' && (
            <PowerLossSyncPortalView
              lang={lang}
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              customers={customers}
              fiberHealthAlerts={fiberHealthAlerts}
              fieldTasks={fieldHubState.tasks}
              autoSyncConfig={autoSyncConfig}
              autoSyncing={autoSyncing}
              primaryCustomerUrl={primaryCustomerUrl}
              oltPortalUrl={oltPortalUrl}
              readOnly={isReadOnlyProfile}
              canViewFinancials={activeProfile.canViewFinancials}
              onTriggerSyncNow={() => setManualSyncTick((t) => t + 1)}
              onOpenSyncModal={handleOpenSyncModal}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={(onu) => handleAuditOnu(onu.id)}
              onDispatchToFieldStaff={handleDispatchToFieldStaff}
              onUpdateCustomer={handleUpdateCustomer}
              onSelectTab={handleSelectTab}
              onSaveDailyLogToCloud={(entry) => {
                void savePowerLossDailyReportToFirestore(entry).catch(() => undefined);
              }}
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
              onUpdateCustomer={handleUpdateCustomer}
              onOpenFiberAudit={handleAuditOnu}
              onInspectLine={handleInspectLine}
              onOpenSyncModal={handleOpenSyncModal}
              oltPortalUrl={oltPortalUrl}
              onReauthorizeOnuResult={handleReauthorizeOnuResult}
              onReauthorizeBatchComplete={handleReauthorizeBatchComplete}
              readOnly={isReadOnlyProfile}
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
              readOnly={isReadOnlyProfile}
            />
          )}

          {activeTab === 'statistics' && (
            <StatisticsView
              lang={lang}
              canEditReportConfig={isAdminProfile}
              systemInfo={systemInfo}
              ports={ports}
              onus={onus}
              vlans={vlans}
              alarms={alarms}
              fiberHealthAlerts={fiberHealthAlerts}
              fieldTasks={fieldHubState.tasks}
              recentSmsAlerts={oltSmsAlertConfig.recentAlerts}
              customers={customers}
              billingSummary={billingSummary}
              ponHistory={ponTrafficHistory}
              thresholds={ponThresholds}
              onUpdateThresholds={handleUpdatePonThresholds}
              onResetCounters={handleResetCounters}
              onNotify={notify}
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
                if (isReadOnlyRef.current) {
                  notify('Read-Only মোড: Hostname পরিবর্তন করার অনুমতি নেই।');
                  return;
                }
                setSystemInfo((s) => ({ ...s, hostname }));
                setUnsavedChanges(true);
                notify(`System hostname updated to ${hostname}.`);
              }}
              onUpdateOltPortalUrl={(url) => {
                if (isReadOnlyRef.current) {
                  notify('Read-Only মোড: OLT URL পরিবর্তন করার অনুমতি নেই।');
                  return;
                }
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
              readOnly={isReadOnlyProfile}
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
                if (isReadOnlyRef.current) {
                  notify('Read-Only মোড: OLT URL পরিবর্তন করার অনুমতি নেই।');
                  return;
                }
                setOltPortalUrl(url);
                try {
                  localStorage.setItem('olt_portal_url', url);
                } catch {
                  // ignore storage errors
                }
                notify(`Connected OLT URL updated to ${url}`);
              }}
              onUpdatePrimaryCustomerUrl={(url) => {
                if (isReadOnlyRef.current) {
                  notify('Read-Only মোড: Billing URL পরিবর্তন করার অনুমতি নেই।');
                  return;
                }
                setPrimaryCustomerUrl(url);
                try {
                  localStorage.setItem('olt_primary_customer_url_v1', url);
                } catch {
                  // ignore storage errors
                }
                notify(`Customers Web URL updated to ${url}`);
              }}
              onAddLiveOnuReading={(entry) => {
                if (isReadOnlyRef.current) {
                  notify('Read-Only মোড: নতুন ONU যোগ করার অনুমতি নেই।');
                  return;
                }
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
                  ponTechnology: inferPonTechnology({
                    ponPortLabel: entry.ponPortId,
                    oltModel: systemInfo.model,
                  }),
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
              onOpenSyncModal={handleOpenSyncModal}
              onRequestClearAllData={handleRequestClearAllData}
              systemInfo={systemInfo}
              billingSummary={billingSummary}
              thresholds={ponThresholds}
              alarms={alarms}
              fiberHealthAlerts={fiberHealthAlerts}
              fieldTasks={fieldHubState.tasks}
              initialPortalSection={portalSection}
              onNavigateTab={handleSelectTab}
              onOpenTopologyMap={handleOpenTopologyMap}
              onOpenCableRoutes={handleOpenCableRoutes}
              onOpenSplitters={handleOpenSplitters}
              onOpenDriveBackup={handleOpenDriveBackup}
              onOpenWebLinks={handleOpenWebLinks}
              allowedPortals={activeProfile.allowedPortals}
              canViewFinancials={canViewFinancials}
              readOnly={isReadOnlyProfile}
            />
          )}

          {activeTab === 'ai-intelligence' && (
            <AiIntelligenceView
              lang={lang}
              onus={onus}
              customers={customers}
              alarms={alarms}
              fiberHealthAlerts={fiberHealthAlerts}
              fieldTasks={fieldHubState.tasks}
              fiberSplitters={fiberSplitters}
              systemInfo={systemInfo}
              onInspectLine={handleInspectLine}
              onOpenFiberAudit={handleAuditOnu}
              onOpenCustomersTab={() => handleSelectTab('customers')}
              onOpenFieldStaffTab={() => handleSelectTab('field-staff')}
              onNotify={notify}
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
            onOpenOpticalHealthDiagnostic={handleOpenOpticalHealthDiagnostic}
            readOnly={isReadOnlyProfile}
          />
        )}

        {/* Optical Health Diagnostic (SFP DOM) Modal */}
        {opticalDiagnosticPortId !== null && (
          <OpticalHealthDiagnosticModal
            ports={ports}
            initialPortId={opticalDiagnosticPortId}
            oltPortalUrl={oltPortalUrl}
            onClose={() => setOpticalDiagnosticPortId(null)}
            onSyncPort={handleUpdatePort}
          />
        )}

        {/* OLT Uplink Port Insights Modal */}
        {portInsightsPortId !== null && (
          <PortInsightsModal
            ports={ports}
            ponHistory={ponTrafficHistory}
            oltPortalUrl={oltPortalUrl}
            initialPortId={portInsightsPortId === 'ALL' ? null : portInsightsPortId}
            autoSyncIntervalSec={autoSyncConfig.intervalSec}
            onClose={() => setPortInsightsPortId(null)}
            onUpdatePort={handleUpdatePort}
            onSyncPorts={applyPortUpdates}
            readOnly={isReadOnlyProfile}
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
            onOpenCustomerFiberMap={handleOpenCustomerFiberMap}
            onUpdateOnu={handleUpdateOnu}
            onDispatchToFieldStaff={handleDispatchToFieldStaff}
            readOnly={isReadOnlyProfile}
          />
        )}

        {/* App Link & Customer Web Links Manager Modal */}
        {webLinksModalOpen && (
          <CustomerWebLinksModal
            primaryCustomerUrl={primaryCustomerUrl}
            customerLinks={customerLinks}
            onus={onus}
            onUpdatePrimaryCustomerUrl={(url) => {
              if (isReadOnlyRef.current) {
                notify('Read-Only মোড: Web URL পরিবর্তন করার অনুমতি নেই।');
                return;
              }
              setPrimaryCustomerUrl(url);
              try {
                localStorage.setItem('olt_primary_customer_url_v1', url);
              } catch {
                // ignore storage errors
              }
              notify('Customers Web Link আপডেট করা হয়েছে।');
            }}
            onAddCustomerLink={(link) => {
              if (isReadOnlyRef.current) {
                notify('Read-Only মোড: লিংক যোগ করার অনুমতি নেই।');
                return;
              }
              persistCustomerLinks([link, ...customerLinks]);
              notify(`${link.label} যুক্ত করা হয়েছে।`);
            }}
            onDeleteCustomerLink={(id) => {
              if (isReadOnlyRef.current) {
                notify('Read-Only মোড: লিংক মুছে ফেলার অনুমতি নেই।');
                return;
              }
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
            isAdmin={isAdminProfile}
            companyName={companySettings.companyName}
            teamProfiles={teamProfiles}
            teamInviteCode={fieldHubState.teamInviteCode}
            onEnterApp={() => setStoreModalOpen(false)}
            onClose={() => setStoreModalOpen(false)}
          />
        )}

        {/* Role-Based Profile Settings & Company Info Modal */}
        {profileSettingsOpen && (
          <ProfileSettingsModal
            open={profileSettingsOpen}
            onClose={() => setProfileSettingsOpen(false)}
            lang={lang}
            companySettings={companySettings}
            onSaveCompanySettings={handleSaveCompanySettings}
            teamProfiles={teamProfiles}
            onSaveTeamProfiles={handleSaveTeamProfiles}
            activeProfile={activeProfile}
            authSession={authSession}
            onSwitchActiveProfile={handleSwitchActiveProfile}
            onNotify={notify}
            initialTab={profileSettingsInitialTab}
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

      {/* Persistent Responsive Bottom Dock (Always-Visible Quick Search + Navigation Bar) */}
      <nav
        aria-label="Mobile and Desktop Bottom Navigation and Quick Search"
        className={`fixed bottom-0 right-0 left-0 ${
          sidebarCollapsed ? 'lg:left-[58px]' : 'lg:left-72'
        } z-40 bg-[#080D1A]/92 backdrop-blur-xl border-t border-slate-800/80 shadow-[0_-8px_30px_rgba(2,6,23,0.55)] pb-[env(safe-area-inset-bottom)]`}
      >
        {(() => {
          const canGoBack =
            navHistory.length > 0 ||
            !showErpHub ||
            mobileSidebarOpen ||
            syncModalOpen ||
            webLinksModalOpen ||
            portInsightsPortId !== null ||
            opticalDiagnosticPortId !== null ||
            selectedPortId !== null ||
            inspectedLineOnu !== null ||
            storeModalOpen ||
            clearConfirmOpen ||
            (rebootModalOpen && rebootingProgress === null);
          const currentLocationLabel = showErpHub
            ? lang === 'bn'
              ? 'ERP হোম'
              : 'ERP Home'
            : getErpNavLabel(activeTab, lang);

          const mobileNavDock = (
            <div className="grid grid-cols-5 items-center h-[52px] px-1.5 gap-1">
              <button
                type="button"
                onClick={handleGoBack}
                disabled={!canGoBack}
                aria-label={lang === 'bn' ? 'পিছনে যান' : 'Go Back'}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  canGoBack
                    ? 'text-slate-200 hover:bg-slate-800/80 cursor-pointer'
                    : 'text-slate-500 opacity-45 cursor-not-allowed'
                }`}
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>{lang === 'bn' ? 'ব্যাক' : 'Back'}</span>
              </button>

              <button
                type="button"
                onClick={handleGoHomeBar}
                aria-label={lang === 'bn' ? 'হোম হাব' : 'Home Hub'}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  showErpHub
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-300 hover:bg-slate-800/80'
                }`}
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>{lang === 'bn' ? 'হাব' : 'Hub'}</span>
              </button>

              {canProfileAccessTab(activeProfile, 'overview') ? (
                <button
                  type="button"
                  onClick={() => handleSelectTab('overview')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    !showErpHub && activeTab === 'overview'
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'ড্যাশবোর্ড' : 'Dashboard'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab('my-dashboard')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    !showErpHub && activeTab === 'my-dashboard'
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'আমার কাজ' : 'My Work'}</span>
                </button>
              )}

              {canProfileAccessTab(activeProfile, 'onu') ? (
                <button
                  type="button"
                  onClick={() => handleSelectTab('onu')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                    !showErpHub && activeTab === 'onu'
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <Radio className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'ONU' : 'ONUs'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab('field-staff')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    !showErpHub && activeTab === 'field-staff'
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'text-slate-300 hover:bg-slate-800/80'
                  }`}
                >
                  <Radio className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'কাজ' : 'Tasks'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenMobileSidebar}
                aria-label={lang === 'bn' ? 'সব মেনু খুলুন' : 'Open all modules menu'}
                className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold text-slate-200 hover:bg-slate-800/80 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Menu className="w-4 h-4 shrink-0 text-sky-400" />
                <span>{lang === 'bn' ? 'মেনু' : 'Menu'}</span>
              </button>
            </div>
          );

          const desktopBackButton = (
            <button
              type="button"
              onClick={handleGoBack}
              disabled={!canGoBack}
              aria-label={lang === 'bn' ? 'পিছনে যান' : 'Go Back'}
              className={`min-h-[40px] px-4 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                canGoBack
                  ? 'bg-[#0F172A] hover:bg-slate-800 border-slate-700/80 text-white cursor-pointer active:scale-[0.98]'
                  : 'bg-[#080D1A] border-slate-800 text-slate-500 opacity-50 cursor-not-allowed'
              }`}
            >
              <ArrowLeft className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{lang === 'bn' ? 'ব্যাক' : 'Back'}</span>
            </button>
          );

          const desktopHomeButton = (
            <button
              type="button"
              onClick={handleGoHomeBar}
              aria-label={lang === 'bn' ? 'হোম স্ক্রিনে যান' : 'Go to Home'}
              className={`min-h-[40px] px-4 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                showErpHub
                  ? 'bg-sky-500 hover:bg-sky-400 border-sky-400 text-slate-950 font-bold shadow-sm'
                  : 'bg-[#0F172A] hover:bg-slate-800 border-sky-500/40 text-sky-300'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? 'হোম' : 'Home'}</span>
            </button>
          );

          return (
            <BottomQuickSearchBar
              lang={lang}
              systemInfo={systemInfo}
              customers={customers}
              onus={onus}
              lowRxThresholdDbm={ponThresholds.defaultMinRxDbm}
              canAccessCustomers={canProfileAccessTab(activeProfile, 'customers')}
              canAccessOnu={canProfileAccessTab(activeProfile, 'onu')}
              canAccessFiberAudit={canProfileAccessTab(activeProfile, 'cable-auditor')}
              onInspectLine={(onu) => setInspectedLineOnu(onu)}
              onOpenCustomersTab={() => handleSelectTab('customers')}
              onOpenOnuById={(onuId) => {
                setPendingInspectOnuId(onuId);
                handleSelectTab('onu');
              }}
              onOpenOnuTab={() => handleSelectTab('onu')}
              onOpenFiberAudit={handleAuditOnu}
              desktopLeftSlot={desktopBackButton}
              desktopRightSlot={desktopHomeButton}
              currentLocationLabel={currentLocationLabel}
              mobileNavSlot={mobileNavDock}
            />
          );
        })()}
      </nav>

      {/* Subtle Toast Notification */}
      {toast && (
        <div className="fixed bottom-28 lg:bottom-20 right-4 sm:right-5 z-50 flex items-center gap-2.5 rounded-xl bg-[#0D1426]/95 backdrop-blur-md border border-slate-700/80 px-4 py-2.5 shadow-2xl text-xs text-white">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
