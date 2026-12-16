import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Cable,
  Check,
  Cloud,
  Columns2,
  Cpu,
  ExternalLink,
  GitBranch,
  Globe,
  KeyRound,
  LayoutGrid,
  Layers,
  Link2,
  Lock,
  MessageSquare,
  MessageSquareWarning,
  Moon,
  Network,
  Receipt,
  RefreshCw,
  Save,
  Server,
  Sliders,
  Sun,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import {
  AlarmEntry,
  AutoSyncConfig,
  BillingPortalSummary,
  CustomerProfile,
  FiberHealthAlert,
  FieldWorkOrder,
  NavTab,
  OltPort,
  OnuDevice,
  PonThresholdConfig,
  PortalPermissionKey,
  TeamMemberProfile,
} from '../types/olt';
import { auditCableInfrastructure } from '../utils/opticalCableAuditEngine';
import { DEFAULT_PON_THRESHOLDS } from '../utils/ponThresholds';
import { ERP_NAV_ITEMS, getErpNavLabel } from '../utils/navItems';
import type { AppSessionState } from '../utils/oltAuth';
import { canProfileAccessTab } from '../utils/orgProfileStore';
import type { AppTheme } from '../utils/theme';
import { PWAInstallButton } from './PWAInstallButton';
import type { PortalSectionKey } from './SynchronizedPortalsMatrix';
import {
  ERP_MODULE_THEMES,
  PORTAL_BRAND_THEMES,
  PortalBrandLogo,
  getPortalForNavTab,
} from './PortalLogos';

interface ErpOrbitalHubProps {
  mode: 'login' | 'launcher';
  lang: 'en' | 'bn';
  onToggleLang?: () => void;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  selectedTab?: NavTab | null;
  onSelectSystem: (tab: NavTab) => void;
  hubResetToken?: number;
  hostname?: string;
  mgmtIp?: string;
  model?: string;
  firmwareVersion?: string;
  oltPortalUrl: string;
  primaryCustomerUrl?: string;
  bandwidthAlertCount?: number;
  bandwidthAlertTitle?: string;
  pendingFieldTaskCount?: number;
  pendingAuthorizationCount?: number;
  onlineOnuCount?: number;
  totalOnuCount?: number;
  customerCount?: number;
  rxTrafficMbps?: number;
  txTrafficMbps?: number;
  temperatureC?: number;
  unsavedChanges?: boolean;
  onSaveConfig?: () => void;
  livePolling?: boolean;
  onToggleLivePolling?: () => void;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  autoSyncConfig?: AutoSyncConfig;
  onTriggerSyncNow?: () => void;
  onOpenSyncModal?: () => void;
  firebaseUserEmail?: string | null;
  onSignInFirebase?: () => void;
  onSignOutFirebase?: () => void;
  onOpenFiberAudit?: () => void;
  onOpenTopologyMap?: () => void;
  onOpenCableRoutes?: () => void;
  onOpenSplitters?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenWebLinks?: () => void;
  onOpenRebootModal?: () => void;
  authSession?: AppSessionState;
  onOpenAuthSidebar?: (panel?: 'login' | 'forgot') => void;
  oltSmsAlertsEnabled?: boolean;
  oltSmsGatewayConfigured?: boolean;
  oltSmsGatewayProvider?: string;
  oltSmsStaffCount?: number;
  oltSmsUpdating?: boolean;
  onToggleOltSmsAlerts?: () => void;
  compact?: boolean;
  ports?: OltPort[];
  onus?: OnuDevice[];
  customers?: CustomerProfile[];
  thresholds?: PonThresholdConfig;
  billingSummary?: BillingPortalSummary | null;
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  fieldTasks?: FieldWorkOrder[];
  onOpenPortalSection?: (section: PortalSectionKey) => void;
  activeProfile?: TeamMemberProfile;
  readOnly?: boolean;
}

const MODULE_DESCRIPTIONS: Record<NavTab, { en: string; bn: string }> = {
  overview: {
    en: 'Live OLT chassis health, PON port uplinks, temperature, and quick OLT portal access.',
    bn: 'লাইভ OLT চ্যাসিস স্ট্যাটাস, PON পোর্ট, তাপমাত্রা ও সরাসরি OLT ওয়েব পোর্টাল।',
  },
  customers: {
    en: 'Synchronized ISP billing portal metrics, active/due accounts, and customer directory.',
    bn: 'বিলিং পোর্টাল মেট্রিক্স, সক্রিয়/বকেয়া গ্রাহক ও সরাসরি কাস্টমার CRM।',
  },
  'cable-auditor': {
    en: '1490nm OTDR optical fiber attenuation audit, core conflict alerts, and splitter loss budget.',
    bn: '1490nm অপটিক্যাল ফাইবার লস অডিট, কোর কনফ্লিক্ট ও স্প্লিটার পাওয়ার বাজেট।',
  },
  'field-staff': {
    en: 'Customer complaint queue, field technician dispatches, and live fault alarms.',
    bn: 'গ্রাহক অভিযোগ, ফিল্ড টেকনিশিয়ান ডিসপ্যাচ ও লাইভ ফল্ট অ্যালার্ম।',
  },
  'sfp-telemetry': {
    en: 'Optical SFP DOM diagnostics: Tx/Rx power (dBm), transceiver temperature, and bias telemetry.',
    bn: 'অপটিক্যাল SFP Tx/Rx পাওয়ার (dBm), তাপমাত্রা ও আপলিংক ডায়াগনস্টিকস।',
  },
  bandwidth: {
    en: 'Live uplink & PON throughput (Rx/Tx Mbps), traffic alerts, and congestion checks.',
    bn: 'লাইভ আপলিংক ও PON ব্যান্ডউইথ (Rx/Tx Mbps) এবং ট্রাফিক অ্যালার্ট।',
  },
  onu: {
    en: 'All connected ONUs with online, LOS, dying gasp, optical power, and authorization states.',
    bn: 'সব ONU ডিভাইস, অনলাইন/LOS অবস্থা, অপটিক্যাল পাওয়ার ও অথোরাইজেশন।',
  },
  deployment: {
    en: 'ONU provisioning, PON topology map, office fiber cable routes, and splitter assignments.',
    bn: 'নতুন ONU প্রভিশনিং, টপোলজি ম্যাপ, ক্যাবল রুট ও স্প্লিটার ম্যানেজমেন্ট।',
  },
  'mac-matching': {
    en: 'Cross-match OLT ONU MAC/SN records automatically against ISP billing subscribers.',
    bn: 'OLT ONU MAC/SN-এর সাথে বিলিং গ্রাহকের অটো ম্যাচিং ও অসামঞ্জস্য শনাক্তকরণ।',
  },
  'home-systems': {
    en: 'Manage multiple OLT profiles, gateway endpoints, and live portal credentials.',
    bn: 'একাধিক OLT প্রোফাইল, গেটওয়ে এন্ডপয়েন্ট ও পোর্টাল সংযোগ ব্যবস্থাপনা।',
  },
  configuration: {
    en: 'Optical dBm thresholds, PON warning rules, and OLT operational preferences.',
    bn: 'অপটিক্যাল dBm থ্রেশহোল্ড, সতর্কতা সীমা ও OLT কনফিগারেশন।',
  },
  statistics: {
    en: 'Network reliability summaries, optical health trends, and operational alarm logs.',
    bn: 'নেটওয়ার্ক পারফরম্যান্স রিপোর্ট, অপটিক্যাল হেলথ ও অ্যালার্ম ইতিহাস।',
  },
  maintenance: {
    en: 'Cloud sync diagnostics, Drive backup, Web links, SMS alerts, theme/language, and OLT reboot.',
    bn: 'ক্লাউড সিঙ্ক, ড্রাইভ ব্যাকআপ, ওয়েব লিংক, অটো SMS, থিম ও OLT রিবুট কন্ট্রোল।',
  },
  'ai-intelligence': {
    en: 'Automated fault correlation, optical degradation diagnostics, and maintenance recommendations.',
    bn: 'অটোমেটেড ফল্ট বিশ্লেষণ, সিগন্যাল ড্রপ ডায়াগনস্টিকস ও রক্ষণাবেক্ষণ পরামর্শ।',
  },
  'my-dashboard': {
    en: 'Personal operator workspace, assigned field tickets, and active session status.',
    bn: 'ব্যক্তিগত অপারেটর ড্যাশবোর্ড, নির্ধারিত ফিল্ড টিকেট ও সেশন তথ্য।',
  },
  'live-olt': {
    en: 'Synchronized multi-portal directory: Split view, OLT Web, Billing Web, and network tools.',
    bn: 'সব পোর্টাল হাব: স্প্লিট ভিউ, OLT ওয়েব, বিলিং ওয়েব ও নেটওয়ার্ক টুলস।',
  },
  'power-loss-portal': {
    en: 'High optical loss (≤ -23 dBm) Billing + OLT customer sync & daily auto-updated WhatsApp dispatch.',
    bn: '≤ -23 dBm অতিরিক্ত পাওয়ার লস ও বিলিং-OLT সমন্বিত কাস্টমার পোর্টাল এবং দৈনিক অটো WhatsApp রিপোর্ট।',
  },
};

export const ErpOrbitalHub: React.FC<ErpOrbitalHubProps> = ({
  mode,
  lang,
  onToggleLang,
  theme = 'dark',
  onToggleTheme,
  selectedTab = null,
  onSelectSystem,
  hubResetToken = 0,
  hostname = 'DIP-OLT-CORE',
  mgmtIp = '103.158.206.4',
  model = 'FD1608S-B0',
  firmwareVersion,
  oltPortalUrl,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  bandwidthAlertCount = 0,
  bandwidthAlertTitle,
  pendingFieldTaskCount = 0,
  pendingAuthorizationCount = 0,
  onlineOnuCount = 0,
  totalOnuCount = 0,
  customerCount = 0,
  rxTrafficMbps = 0,
  txTrafficMbps = 0,
  temperatureC,
  unsavedChanges = false,
  onSaveConfig,
  livePolling = true,
  onToggleLivePolling,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  autoSyncConfig,
  onTriggerSyncNow,
  onOpenSyncModal,
  firebaseUserEmail,
  onSignInFirebase,
  onSignOutFirebase,
  onOpenFiberAudit,
  onOpenTopologyMap,
  onOpenCableRoutes,
  onOpenSplitters,
  onOpenDriveBackup,
  onOpenWebLinks,
  onOpenRebootModal,
  authSession,
  onOpenAuthSidebar,
  oltSmsAlertsEnabled = false,
  oltSmsGatewayConfigured = false,
  oltSmsGatewayProvider = 'generic',
  oltSmsStaffCount = 0,
  oltSmsUpdating = false,
  onToggleOltSmsAlerts,
  compact = false,
  ports = [],
  onus = [],
  customers = [],
  thresholds = DEFAULT_PON_THRESHOLDS,
  billingSummary = null,
  alarms = [],
  fiberHealthAlerts = [],
  fieldTasks = [],
  onOpenPortalSection,
  activeProfile,
  readOnly = false,
}) => {
  const isBn = lang === 'bn';
  const [focusedTab, setFocusedTab] = useState<NavTab | null>(null);
  const [hoveredTab, setHoveredTab] = useState<NavTab | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  // Return to the clean circular ERP ring whenever parent triggers a hub reset
  useEffect(() => {
    setFocusedTab(null);
  }, [hubResetToken]);

  const ringItems = useMemo(
    () => ERP_NAV_ITEMS.filter((item) => canProfileAccessTab(activeProfile, item.id)),
    [activeProfile]
  );

  // Ensure focusedTab stays valid if RBAC profile switches
  useEffect(() => {
    if (focusedTab && !ringItems.some((i) => i.id === focusedTab)) {
      setFocusedTab(null);
    }
  }, [focusedTab, ringItems]);

  const canSeePortal = (key: PortalPermissionKey) =>
    activeProfile?.allowedPortals ? Boolean(activeProfile.allowedPortals[key]) : true;
  const canViewFinancials =
    activeProfile?.role === 'admin' ? true : activeProfile?.canViewFinancials ?? true;

  const oltFailed =
    autoSyncConfig?.lastOltStatus === 'blocked' ||
    autoSyncConfig?.lastOltStatus === 'auth-error';
  const billingFailed =
    autoSyncConfig?.lastBillingStatus === '2fa' ||
    autoSyncConfig?.lastBillingStatus === 'auth-error';
  const hasSyncFailure = Boolean(oltFailed || billingFailed || autoSyncConfig?.lastError);
  const isSyncHealthy = Boolean(autoSyncEnabled && !hasSyncFailure);

  // Live per-module telemetry calculations (computed cleanly only as needed)
  const billingMetrics = useMemo(() => {
    let active = 0;
    let due = 0;
    let online = 0;
    for (const c of customers) {
      if (c.billingStatus === 'Active') active++;
      else if (c.billingStatus === 'Due') due++;
      if (c.connectionStatus === 'Online' || (!c.connectionStatus && c.billingStatus === 'Active')) {
        online++;
      }
    }
    return {
      total: billingSummary?.totalPortalCustomers ?? customers.length,
      active: billingSummary?.userStatusActive ?? active,
      online: billingSummary?.userStatusOnline ?? online,
      due,
      collectionToday: billingSummary?.collectionTodayBdt ?? 0,
      collectionMonth: billingSummary?.collectionMonthBdt ?? 0,
      openTickets: billingSummary?.openTicketsCount ?? 0,
    };
  }, [billingSummary, customers]);

  const oltMetrics = useMemo(() => {
    const online = onus.filter((o) => o.status === 'Online').length;
    const los = onus.filter((o) => o.status === 'LOS' || o.status === 'Dying Gasp').length;
    const offline = onus.filter((o) => o.status === 'Offline').length;
    const ponPorts = ports.filter((p) => p.group === 'PON');
    const ponUp = ponPorts.filter((p) => p.status === 'Up').length;
    return {
      online,
      total: onus.length,
      los,
      offline,
      ponUp,
      ponTotal: ponPorts.length,
      pendingAuth: pendingAuthorizationCount,
    };
  }, [onus, ports, pendingAuthorizationCount]);

  const auditorMetrics = useMemo(() => {
    const report = auditCableInfrastructure(ports, onus, customers, thresholds, '1490');
    return {
      totalLinks: report.kpis.totalLinks,
      passCount: report.kpis.passCount,
      warnCount: report.kpis.warnCount,
      failCount: report.kpis.failCount,
      conflicts: report.kpis.coreConflictCount,
      avgExcessLossDb: report.kpis.avgExcessLossDb,
    };
  }, [ports, onus, customers, thresholds]);

  const complaintMetrics = useMemo(() => {
    const openField = fieldTasks.filter(
      (t) => t.status === 'pending' || t.status === 'in-progress'
    );
    const criticalField = openField.filter(
      (t) => t.priority === 'critical' || t.priority === 'high'
    );
    const resolvedField = fieldTasks.filter((t) => t.status === 'verified-resolved').length;
    const activeAlarms = alarms.filter((a) => !a.acknowledged).length;
    const activeFiberAlerts = fiberHealthAlerts.filter((a) => !a.acknowledged).length;
    return {
      openField,
      openFieldCount: openField.length,
      criticalCount: criticalField.length,
      resolvedCount: resolvedField,
      activeAlarms,
      activeFiberAlerts,
      billingTickets: billingSummary?.openTicketsCount ?? 0,
    };
  }, [fieldTasks, alarms, fiberHealthAlerts, billingSummary]);

  const sfpMetrics = useMemo(() => {
    const sfpPorts = ports.filter(
      (p) => p.media === 'Fiber' || p.group === 'PON' || p.group === 'GE_SFP' || p.group === 'XGE'
    );
    const upCount = sfpPorts.filter((p) => p.status === 'Up').length;
    const temps = sfpPorts
      .map((p) => p.temperatureC)
      .filter((t): t is number => t !== null && Number.isFinite(t));
    const txValues = sfpPorts
      .map((p) => p.txPowerDbm)
      .filter((t): t is number => t !== null && Number.isFinite(t));
    const maxTemp = temps.length > 0 ? Math.max(...temps) : null;
    const avgTx =
      txValues.length > 0
        ? txValues.reduce((acc, val) => acc + val, 0) / txValues.length
        : null;
    const hotOrWarn = sfpPorts.filter(
      (p) =>
        (p.temperatureC !== null && p.temperatureC >= 60) ||
        (p.adminEnabled && p.status !== 'Up')
    ).length;
    return {
      sfpPorts,
      total: sfpPorts.length,
      upCount,
      maxTemp,
      avgTx,
      hotOrWarn,
    };
  }, [ports]);

  const macMetrics = useMemo(() => {
    const matched = customers.filter((c) => Boolean(c.linkedOnuId)).length;
    return {
      totalCustomers: customers.length,
      matched,
      unmatched: Math.max(0, customers.length - matched),
      totalOnus: onus.length,
    };
  }, [customers, onus]);

  const handleSave = () => {
    if (!onSaveConfig) return;
    onSaveConfig();
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const handleNodeTap = (tab: NavTab) => {
    if (mode === 'login') {
      onSelectSystem(tab);
      return;
    }
    setFocusedTab(tab);
  };

  const openPortal = (section: PortalSectionKey) => {
    if (onOpenPortalSection) {
      onOpenPortalSection(section);
    } else {
      onSelectSystem('live-olt');
    }
  };

  const getBadgeForTab = (tab: NavTab): { count: number; tone: 'rose' | 'emerald' | 'amber' } | null => {
    if (tab === 'bandwidth' && bandwidthAlertCount > 0) {
      return { count: bandwidthAlertCount, tone: 'rose' };
    }
    if (tab === 'field-staff' && pendingFieldTaskCount > 0) {
      return { count: pendingFieldTaskCount, tone: 'emerald' };
    }
    if (tab === 'deployment' && pendingAuthorizationCount > 0) {
      return { count: pendingAuthorizationCount, tone: 'amber' };
    }
    if (tab === 'cable-auditor' && auditorMetrics.failCount > 0) {
      return { count: auditorMetrics.failCount, tone: 'rose' };
    }
    if (tab === 'power-loss-portal') {
      const highLossCount = onus.filter(
        (o) =>
          o.status === 'LOS' ||
          (o.rxPowerDbm !== null && Number.isFinite(o.rxPowerDbm) && o.rxPowerDbm <= -23)
      ).length;
      if (highLossCount > 0) {
        return { count: highLossCount, tone: 'rose' };
      }
    }
    return null;
  };

  const hoveredItem = hoveredTab ? ringItems.find((i) => i.id === hoveredTab) : null;
  const focusedItem = focusedTab ? ringItems.find((i) => i.id === focusedTab) || null : null;

  // Radial HUD segmented ticks (inspired by the circular ERP HUD diagram)
  const hudTicks = useMemo(() => {
    const count = 60;
    return Array.from({ length: count }, (_, idx) => {
      const deg = (idx * 360) / count;
      const rad = (deg * Math.PI) / 180;
      const isMajor = idx % 5 === 0;
      const r1 = isMajor ? 182 : 187;
      const r2 = 194;
      return {
        idx,
        x1: 200 + r1 * Math.cos(rad),
        y1: 200 + r1 * Math.sin(rad),
        x2: 200 + r2 * Math.cos(rad),
        y2: 200 + r2 * Math.sin(rad),
        isMajor,
      };
    });
  }, []);

  const radiusPct = 37.5;

  const renderExclusiveDetailPanel = (item: (typeof ringItems)[number]) => {
    const Icon = item.icon;
    const desc = MODULE_DESCRIPTIONS[item.id];
    const title = getErpNavLabel(item.id, lang);
    const modTheme = ERP_MODULE_THEMES[item.id];
    const portalLogoKey = getPortalForNavTab(item.id);

    return (
      <section
        aria-label={`${title} focused details`}
        className={`relative z-10 overflow-hidden max-w-4xl mx-auto rounded-2xl bg-[#080F1E] border ${modTheme.borderClass} p-4 sm:p-6 space-y-5 shadow-[0_24px_60px_-20px_rgba(14,165,233,0.28)]`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r ${modTheme.gradientClass}`}
        />
        {/* Exclusive Panel Header: Back to ERP Wheel + Open Full Workspace */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setFocusedTab(null)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'ERP হাব (সব আইকন)' : 'All ERP Icons'}</span>
            </button>

            {portalLogoKey ? (
              <PortalBrandLogo portal={portalLogoKey} size="lg" />
            ) : (
              <div
                className={`w-11 h-11 rounded-xl ${modTheme.iconBgClass} border ${modTheme.borderClass} flex items-center justify-center shrink-0`}
                style={{ boxShadow: `0 0 22px -6px ${modTheme.glowRgba}` }}
              >
                <Icon className={`w-5 h-5 ${modTheme.iconTextClass}`} />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  {title}
                </h2>
                <span className={`text-[10px] font-mono ${modTheme.badgeTextClass} shrink-0`}>
                  · {modTheme.code}
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate">
                {isBn ? desc.bn : desc.en}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectSystem(item.id)}
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-all shadow-lg"
          >
            <span>{isBn ? 'পুরো মডিউল খুলুন' : 'Open Full Module'}</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>

        {/* ONLY the selected module's live synchronized details */}
        {item.id === 'customers' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সক্রিয় গ্রাহক' : 'Active'}</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {billingMetrics.active}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'অনলাইন' : 'Online'}</div>
                <div className="text-xl font-bold font-mono text-sky-300 tabular-nums mt-1">
                  {billingMetrics.online}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'বকেয়া / মেয়াদ' : 'Due'}</div>
                <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                  {billingMetrics.due}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'মোট পোর্টাল' : 'Total Portal'}</div>
                <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                  {billingMetrics.total}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
              {canViewFinancials ? (
                <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
                  <span>
                    {isBn ? 'আজ আদায়:' : 'Today Collection:'}{' '}
                    <strong className="text-emerald-300 text-sm">
                      ৳{billingMetrics.collectionToday.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    {isBn ? 'মাসিক আদায়:' : 'Month Collection:'}{' '}
                    <strong className="text-white text-sm">
                      ৳{billingMetrics.collectionMonth.toLocaleString()}
                    </strong>
                  </span>
                </div>
              ) : (
                <div className="text-xs font-mono text-slate-400">
                  {isBn ? 'আর্থিক হিসাব অ্যাডমিন কর্তৃক সীমিত' : 'Financial summary restricted by Admin'}
                </div>
              )}

              <div className="text-[11px] font-mono text-slate-400 truncate max-w-full">
                {primaryCustomerUrl}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSeePortal('billing') && (
                <button
                  type="button"
                  onClick={() => openPortal('billing')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-sky-500/40 text-sky-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Globe className="w-4 h-4 text-sky-300" />
                  <span>{isBn ? 'বিলিং পোর্টাল খুলুন' : 'Open Billing Portal'}</span>
                </button>
              )}
              <a
                href={primaryCustomerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4 text-cyan-300" />
                <span>{isBn ? 'নতুন ট্যাবে পোর্টাল' : 'Open Web in Tab'}</span>
              </a>
              {!readOnly && onTriggerSyncNow && (
                <button
                  type="button"
                  onClick={onTriggerSyncNow}
                  disabled={autoSyncing}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${autoSyncing ? 'animate-spin' : ''}`} />
                  <span>{isBn ? 'বিলিং সিঙ্ক করুন' : 'Sync Billing Now'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'অনলাইন ONU' : 'ONUs Online'}</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {oltMetrics.online}/{oltMetrics.total}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'PON আপ' : 'PON Ports Up'}</div>
                <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                  {oltMetrics.ponUp}/{oltMetrics.ponTotal}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'LOS / ফল্ট' : 'LOS / Alert'}</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    oltMetrics.los > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {oltMetrics.los}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'চ্যাসিস তাপমাত্রা' : 'Chassis Temp'}</div>
                <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                  {typeof temperatureC === 'number' && Number.isFinite(temperatureC)
                    ? `${temperatureC.toFixed(1)}°C`
                    : 'Normal'}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300 tabular-nums">
              <span>
                {hostname} · {model} · {mgmtIp}
                {firmwareVersion ? ` · FW ${firmwareVersion}` : ''}
              </span>
              <span className="text-slate-400 truncate max-w-full">{oltPortalUrl}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSeePortal('olt') && (
                <button
                  type="button"
                  onClick={() => openPortal('olt')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-emerald-500/40 text-emerald-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Server className="w-4 h-4 text-emerald-300" />
                  <span>{isBn ? 'OLT কনসোল পোর্টাল' : 'Open OLT Portal'}</span>
                </button>
              )}
              <a
                href={oltPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4 text-cyan-300" />
                <span>{isBn ? 'নতুন ট্যাবে OLT ওয়েব' : 'Open OLT Web'}</span>
              </a>
              {onToggleLivePolling && (
                <button
                  type="button"
                  onClick={onToggleLivePolling}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-sky-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${livePolling ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
                  <span>{livePolling ? 'Polling: Live' : 'Polling: Paused'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'cable-auditor' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">PASS</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {auditorMetrics.passCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">WARN</div>
                <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                  {auditorMetrics.warnCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">FAIL / LOS</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    auditorMetrics.failCount > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {auditorMetrics.failCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'গড় Excess Loss' : 'Avg Excess Loss'}</div>
                <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                  {auditorMetrics.avgExcessLossDb.toFixed(2)} dB
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-300 tabular-nums">
              <span>OTDR-5500 · 1490nm · {auditorMetrics.totalLinks} Audited Fiber Drops</span>
              <span className={auditorMetrics.conflicts > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                Core Conflicts: {auditorMetrics.conflicts}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSeePortal('fiberAuditor') && (
                <button
                  type="button"
                  onClick={() => openPortal('auditor')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-cyan-500/40 text-cyan-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Activity className="w-4 h-4 text-cyan-300" />
                  <span>{isBn ? 'লাইভ অডিট ফিড' : 'Live Audit Feed'}</span>
                </button>
              )}
              {onOpenFiberAudit && (
                <button
                  type="button"
                  onClick={onOpenFiberAudit}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Cable className="w-4 h-4 text-cyan-300" />
                  <span>{isBn ? 'প্রথম ONU অডিট' : 'Inspect First Fiber'}</span>
                </button>
              )}
              {onOpenCableRoutes && (
                <button
                  type="button"
                  onClick={onOpenCableRoutes}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Network className="w-4 h-4 text-emerald-300" />
                  <span>{isBn ? 'ক্যাবল রুট' : 'Cable Routes'}</span>
                </button>
              )}
              {onOpenSplitters && (
                <button
                  type="button"
                  onClick={onOpenSplitters}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <GitBranch className="w-4 h-4 text-cyan-300" />
                  <span>{isBn ? 'স্প্লিটার' : 'Splitters'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'field-staff' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'ওপেন ফিল্ড টিকেট' : 'Field Open'}</div>
                <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                  {complaintMetrics.openFieldCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সক্রিয় অ্যালার্ম' : 'Active Alarms'}</div>
                <div className="text-xl font-bold font-mono text-rose-300 tabular-nums mt-1">
                  {complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'বিলিং টিকেট' : 'Web Tickets'}</div>
                <div className="text-xl font-bold font-mono text-sky-300 tabular-nums mt-1">
                  {complaintMetrics.billingTickets}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সমাধান হয়েছে' : 'Resolved'}</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {complaintMetrics.resolvedCount}
                </div>
              </div>
            </div>

            {complaintMetrics.openField.length > 0 && (
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 divide-y divide-slate-800/80">
                {complaintMetrics.openField.slice(0, 4).map((task) => (
                  <div key={task.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">
                        {task.customerName || task.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {task.issueType || task.priority} · {task.assignedStaffName || 'Unassigned'}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-amber-300 uppercase shrink-0">
                      {task.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {canSeePortal('complaints') && (
                <button
                  type="button"
                  onClick={() => openPortal('complaints')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-amber-500/40 text-amber-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <MessageSquareWarning className="w-4 h-4 text-amber-300" />
                  <span>{isBn ? 'অভিযোগ কিউ খুলুন' : 'Open Complaint Queue'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'sfp-telemetry' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সচল SFP' : 'SFP Active'}</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {sfpMetrics.upCount}/{sfpMetrics.total}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'গড় Tx পাওয়ার' : 'Avg Tx dBm'}</div>
                <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                  {sfpMetrics.avgTx !== null ? `${sfpMetrics.avgTx.toFixed(1)} dBm` : '--'}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সর্বোচ্চ তাপমাত্রা' : 'Max Temp'}</div>
                <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                  {sfpMetrics.maxTemp !== null ? `${sfpMetrics.maxTemp.toFixed(0)}°C` : '--'}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সতর্ক পোর্ট' : 'Alert Ports'}</div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    sfpMetrics.hotOrWarn > 0 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {sfpMetrics.hotOrWarn}
                </div>
              </div>
            </div>

            {sfpMetrics.sfpPorts.length > 0 && (
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2">Port</th>
                      <th className="px-3.5 py-2">Status</th>
                      <th className="px-3.5 py-2 text-right">Tx (dBm)</th>
                      <th className="px-3.5 py-2 text-right">Rx (dBm)</th>
                      <th className="px-3.5 py-2 text-right">Temp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {sfpMetrics.sfpPorts.slice(0, 6).map((port) => (
                      <tr key={port.id} className="hover:bg-white/[0.02]">
                        <td className="px-3.5 py-2 text-white font-semibold">{port.id}</td>
                        <td
                          className={`px-3.5 py-2 ${
                            port.status === 'Up' ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {port.status}
                        </td>
                        <td className="px-3.5 py-2 text-right text-cyan-300">
                          {port.txPowerDbm !== null ? port.txPowerDbm.toFixed(2) : '--'}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-200">
                          {port.rxPowerDbm !== null ? port.rxPowerDbm.toFixed(2) : '--'}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-300">
                          {port.temperatureC !== null ? `${port.temperatureC.toFixed(1)}°C` : '--'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {canSeePortal('sfp') && (
                <button
                  type="button"
                  onClick={() => openPortal('sfp')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-teal-500/40 text-teal-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Cpu className="w-4 h-4 text-teal-300" />
                  <span>{isBn ? 'SFP DOM পোর্টাল' : 'Open SFP Portal'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'bandwidth' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
                <div className="text-[11px] text-slate-400">{isBn ? 'ডাউনলোড (Rx)' : 'Download (Rx)'}</div>
                <div className="text-2xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                  {rxTrafficMbps.toFixed(1)} Mbps
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
                <div className="text-[11px] text-slate-400">{isBn ? 'আপলোড (Tx)' : 'Upload (Tx)'}</div>
                <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {txTrafficMbps.toFixed(1)} Mbps
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
                <div className="text-[11px] text-slate-400">{isBn ? 'ব্যান্ডউইথ অ্যালার্ট' : 'Bandwidth Alerts'}</div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                    bandwidthAlertCount > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {bandwidthAlertCount}
                </div>
              </div>
            </div>
          </div>
        )}

        {item.id === 'onu' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'মোট ONU' : 'Total ONUs'}</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                {oltMetrics.total}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'অনলাইন' : 'Online'}</div>
              <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                {oltMetrics.online}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">LOS / Dying Gasp</div>
              <div className="text-xl font-bold font-mono text-rose-300 tabular-nums mt-1">
                {oltMetrics.los}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'অফলাইন' : 'Offline'}</div>
              <div className="text-xl font-bold font-mono text-slate-300 tabular-nums mt-1">
                {oltMetrics.offline}
              </div>
            </div>
          </div>
        )}

        {item.id === 'deployment' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'অনুমোদনের অপেক্ষায়' : 'Pending Auth'}</div>
                <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                  {pendingAuthorizationCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'সচল PON পোর্ট' : 'Active PON'}</div>
                <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                  {oltMetrics.ponUp}/{oltMetrics.ponTotal}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">{isBn ? 'নিবন্ধিত ONU' : 'Deployed ONUs'}</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                  {oltMetrics.total}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {onOpenTopologyMap && (
                <button
                  type="button"
                  onClick={onOpenTopologyMap}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  <Network className="w-4 h-4 text-sky-300" />
                  <span>{isBn ? 'টপোলজি ম্যাপ' : 'Topology Map'}</span>
                </button>
              )}
              {onOpenCableRoutes && (
                <button
                  type="button"
                  onClick={onOpenCableRoutes}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  <Cable className="w-4 h-4 text-emerald-300" />
                  <span>{isBn ? 'ক্যাবল রুট' : 'Cable Routes'}</span>
                </button>
              )}
              {onOpenSplitters && (
                <button
                  type="button"
                  onClick={onOpenSplitters}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  <GitBranch className="w-4 h-4 text-cyan-300" />
                  <span>{isBn ? 'স্প্লিটার তথ্য' : 'Splitters'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'mac-matching' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'ম্যাচড গ্রাহক' : 'Matched Subscribers'}</div>
              <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                {macMetrics.matched}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'আনম্যাচড গ্রাহক' : 'Unmatched'}</div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                {macMetrics.unmatched}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'মোট ONU / গ্রাহক' : 'ONUs / Customers'}</div>
              <div className="text-2xl font-bold font-mono text-white tabular-nums mt-1">
                {macMetrics.totalOnus} / {macMetrics.totalCustomers}
              </div>
            </div>
          </div>
        )}

        {item.id === 'home-systems' && (
          <div className="space-y-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Primary OLT</span>
                <span className="text-white">{hostname} ({mgmtIp})</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">OLT Web URL</span>
                <span className="text-cyan-300 truncate max-w-[320px]">{oltPortalUrl}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Billing Portal</span>
                <span className="text-emerald-300 truncate max-w-[320px]">{primaryCustomerUrl}</span>
              </div>
            </div>
            {!readOnly && onOpenSyncModal && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-cyan-200 text-xs font-semibold cursor-pointer"
              >
                <Sliders className="w-4 h-4" />
                <span>{isBn ? 'অটো সিঙ্ক সেটআপ' : 'Auto-Sync Setup'}</span>
              </button>
            )}
          </div>
        )}

        {item.id === 'configuration' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">Default Min Rx</div>
                <div className="text-lg font-bold text-amber-300 mt-1">
                  {thresholds.defaultMinRxDbm ?? -27} dBm
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">Default Max Rx</div>
                <div className="text-lg font-bold text-cyan-300 mt-1">
                  {thresholds.defaultMaxRxDbm ?? -8} dBm
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
                <div className="text-[11px] text-slate-400">PON Max Bandwidth</div>
                <div className="text-lg font-bold text-emerald-300 mt-1">
                  {thresholds.defaultMaxMbps ?? 1000} Mbps
                </div>
              </div>
            </div>

            {!readOnly && onSaveConfig && (
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                {justSaved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                <span>
                  {justSaved
                    ? isBn
                      ? 'কনফিগ সেভ হয়েছে'
                      : 'Configuration Saved'
                    : unsavedChanges
                    ? isBn
                      ? 'পরিবর্তন সেভ করুন'
                      : 'Save Changes'
                    : isBn
                    ? 'সেভ কনফিগ'
                    : 'Save Config'}
                </span>
              </button>
            )}
          </div>
        )}

        {item.id === 'statistics' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'সক্রিয় অ্যালার্ম' : 'Open Alarms'}</div>
              <div className="text-xl font-bold font-mono text-rose-300 tabular-nums mt-1">
                {complaintMetrics.activeAlarms}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'ফাইবার হেলথ সতর্কতা' : 'Fiber Alerts'}</div>
              <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                {complaintMetrics.activeFiberAlerts}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'অডিট পাস' : 'Audit Pass'}</div>
              <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                {auditorMetrics.passCount}/{auditorMetrics.totalLinks}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5">
              <div className="text-[11px] text-slate-400">{isBn ? 'মোট গ্রাহক' : 'Subscribers'}</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
                {customerCount}
              </div>
            </div>
          </div>
        )}

        {item.id === 'maintenance' && (
          <div className="space-y-4">
            {/* Cloud & Sync Diagnostics */}
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  {hasSyncFailure ? (
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  ) : (
                    <Cloud className="w-4 h-4 text-sky-400" />
                  )}
                  <span>{isBn ? 'ক্লাউড ও সিঙ্ক স্ট্যাটাস' : 'Cloud & Sync Diagnostics'}</span>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {isSyncHealthy ? `OK (${autoSyncIntervalSec}s)` : autoSyncing ? 'Syncing...' : 'Ready'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="flex items-center justify-between rounded-lg bg-[#080F1E] px-3 py-2 border border-slate-800">
                  <span className="text-slate-400">OLT Sync</span>
                  <span className={oltFailed ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                    {autoSyncConfig?.lastOltStatus || 'idle'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-[#080F1E] px-3 py-2 border border-slate-800">
                  <span className="text-slate-400">Billing Sync</span>
                  <span className={billingFailed ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                    {autoSyncConfig?.lastBillingStatus || 'idle'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!readOnly && onTriggerSyncNow && (
                  <button
                    type="button"
                    onClick={onTriggerSyncNow}
                    disabled={autoSyncing}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                    <span>{isBn ? 'সব পোর্টাল সিঙ্ক' : 'Sync All Portals'}</span>
                  </button>
                )}
                {!readOnly && onOpenSyncModal && (
                  <button
                    type="button"
                    onClick={onOpenSyncModal}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-cyan-200 text-xs font-semibold cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>{isBn ? 'সিঙ্ক সেটআপ' : 'Sync Setup'}</span>
                  </button>
                )}
                {!readOnly && onOpenDriveBackup && (
                  <button
                    type="button"
                    onClick={onOpenDriveBackup}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-sky-200 text-xs font-semibold cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5 text-sky-300" />
                    <span>{isBn ? 'ড্রাইভ ব্যাকআপ' : 'Drive Backup'}</span>
                  </button>
                )}
                {!readOnly && onOpenWebLinks && (
                  <button
                    type="button"
                    onClick={onOpenWebLinks}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{isBn ? 'ওয়েব লিংক' : 'Web Links'}</span>
                  </button>
                )}
                {(onSignInFirebase || onSignOutFirebase) &&
                  (firebaseUserEmail ? (
                    <button
                      type="button"
                      onClick={onSignOutFirebase}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-rose-500/40 text-rose-300 text-xs font-medium cursor-pointer"
                    >
                      <span>Cloud Sign out ({firebaseUserEmail})</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSignInFirebase?.()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ক্লাউড সিঙ্ক' : 'Cloud Connect'}</span>
                    </button>
                  ))}
              </div>
            </div>

            {/* Hardware & System Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {!readOnly && onSaveConfig && (
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  {justSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{justSaved ? (isBn ? 'সেভ হয়েছে' : 'Saved') : isBn ? 'সেভ কনফিগ' : 'Save Config'}</span>
                </button>
              )}
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-400" />}
                  <span>{theme === 'dark' ? (isBn ? 'লাইট থিম' : 'Light') : isBn ? 'ডার্ক থিম' : 'Dark'}</span>
                </button>
              )}
              {onToggleLang && (
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-sky-300" />
                  <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
                </button>
              )}
              {!readOnly && onToggleOltSmsAlerts && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={oltSmsAlertsEnabled}
                  disabled={oltSmsUpdating}
                  onClick={onToggleOltSmsAlerts}
                  title={
                    oltSmsGatewayConfigured
                      ? `Provider: ${oltSmsGatewayProvider} · Recipients: ${oltSmsStaffCount}`
                      : 'Configure SMS_PROVIDER & SMS_API_KEY in .env Secrets'
                  }
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer ${
                    oltSmsAlertsEnabled
                      ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200'
                      : 'bg-[#0F172A] border-slate-700 text-slate-200'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>
                    {isBn ? 'অটো OLT ফল্ট SMS' : 'Auto SMS'}: {oltSmsAlertsEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              )}
              {!readOnly && onOpenRebootModal && (
                <button
                  type="button"
                  onClick={onOpenRebootModal}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-medium cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>{isBn ? 'রিবুট OLT' : 'Reboot OLT'}</span>
                </button>
              )}
              {!readOnly && onOpenAuthSidebar && (
                <button
                  type="button"
                  onClick={() => onOpenAuthSidebar('forgot')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-amber-400/35 text-amber-200 text-xs font-medium cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{isBn ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}</span>
                </button>
              )}
              <PWAInstallButton variant="compact" />
            </div>
          </div>
        )}

        {item.id === 'live-olt' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => openPortal('split')}
                className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.split.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
              >
                <PortalBrandLogo portal="split" size="sm" />
                <span>{isBn ? 'সার্চ ও স্প্লিট পোর্টাল' : 'Search & Split Portals'}</span>
              </button>
              {canSeePortal('olt') && (
                <button
                  type="button"
                  onClick={() => openPortal('olt')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.olt.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="olt" size="sm" />
                  <span>{isBn ? 'OLT পোর্টাল' : 'OLT Portal'}</span>
                </button>
              )}
              {canSeePortal('billing') && (
                <button
                  type="button"
                  onClick={() => openPortal('billing')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.billing.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="billing" size="sm" />
                  <span>{isBn ? 'বিলিং পোর্টাল' : 'Billing Portal'}</span>
                </button>
              )}
              {canSeePortal('fiberAuditor') && (
                <button
                  type="button"
                  onClick={() => openPortal('auditor')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.auditor.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="auditor" size="sm" />
                  <span>{isBn ? 'ফাইবার অডিটর ফিড' : 'Fiber Auditor Feed'}</span>
                </button>
              )}
              {canSeePortal('complaints') && (
                <button
                  type="button"
                  onClick={() => openPortal('complaints')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.complaints.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="complaints" size="sm" />
                  <span>{isBn ? 'কমপ্লেইন কিউ' : 'Complaint Queue'}</span>
                </button>
              )}
              {canSeePortal('sfp') && (
                <button
                  type="button"
                  onClick={() => openPortal('sfp')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.sfp.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="sfp" size="sm" />
                  <span>{isBn ? 'SFP DOM পোর্টাল' : 'SFP DOM Portal'}</span>
                </button>
              )}
              {canSeePortal('otherPortals') && (
                <button
                  type="button"
                  onClick={() => openPortal('other')}
                  className={`min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0D1426] hover:bg-slate-800 border ${PORTAL_BRAND_THEMES.other.cardBorderClass} text-white font-semibold cursor-pointer transition-colors`}
                >
                  <PortalBrandLogo portal="other" size="sm" />
                  <span>{isBn ? 'অন্যান্য পোর্টাল ডিরেক্টরি' : 'Other Portals Directory'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {item.id === 'ai-intelligence' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'LOS / সিগন্যাল ফল্ট' : 'LOS & Fiber Alerts'}</div>
              <div className="text-2xl font-bold font-mono text-rose-300 tabular-nums mt-1">
                {oltMetrics.los + complaintMetrics.activeFiberAlerts}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'অতিরিক্ত লস লিংক' : 'Excess Loss Links'}</div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                {auditorMetrics.warnCount + auditorMetrics.failCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'সতর্ক SFP পোর্ট' : 'SFP Warnings'}</div>
              <div className="text-2xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
                {sfpMetrics.hotOrWarn}
              </div>
            </div>
          </div>
        )}

        {item.id === 'my-dashboard' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'অপারেটর' : 'Operator'}</div>
              <div className="text-base font-bold text-white truncate mt-1">
                {authSession?.fullName || authSession?.operatorName || activeProfile?.fullName || 'Operator'}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'আমার পেন্ডিং কাজ' : 'Pending Field Tasks'}</div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-1">
                {pendingFieldTaskCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4">
              <div className="text-[11px] text-slate-400">{isBn ? 'সমাধানকৃত টিকেট' : 'Resolved Tasks'}</div>
              <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
                {complaintMetrics.resolvedCount}
              </div>
            </div>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="rounded-2xl bg-[#0B1224]/95 border border-cyan-500/25 shadow-[0_24px_60px_-15px_rgba(6,182,212,0.22)] p-4 sm:p-6 space-y-5 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-400 via-cyan-400 to-violet-400"
      />
      {/* Subtle architectural radial glow matching the circular ERP HUD aesthetic */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(56, 189, 248, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(56, 189, 248, 0.14) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(14,165,233,0.18),transparent_62%)]"
      />

      {/* Compact Top Hub Identity Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 pb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#070E20] border border-cyan-400/45 flex items-center justify-center shrink-0 overflow-hidden shadow-[0_0_20px_-6px_rgba(34,211,238,0.5)]">
            <img
              src="/icon-192.png"
              alt="Dip Bhola Network ERP"
              className="w-8 h-8 rounded-lg object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
              ERP OLT System
            </h1>
            <p className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
              {hostname} · {model} · {mgmtIp}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'launcher' && !focusedItem && canProfileAccessTab(activeProfile, 'overview') && (
            <button
              type="button"
              onClick={() => onSelectSystem('overview')}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{isBn ? 'ড্যাশবোর্ড সামারি' : 'Dashboard Summary'}</span>
            </button>
          )}
          {focusedItem && (
            <button
              type="button"
              onClick={() => setFocusedTab(null)}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-sky-500/45 text-xs font-semibold text-sky-300 cursor-pointer whitespace-nowrap transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'ERP হাব' : 'ERP Wheel'}</span>
            </button>
          )}

          {mode === 'launcher' && onToggleLivePolling && (
            <button
              type="button"
              onClick={onToggleLivePolling}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                livePolling
                  ? 'bg-[#0F172A] border-sky-400/40 text-sky-200 hover:bg-slate-800'
                  : 'bg-[#0B1224] border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${livePolling ? 'animate-spin' : ''}`}
                style={{ animationDuration: '6s' }}
              />
              <span>{livePolling ? 'Live' : 'Paused'}</span>
            </button>
          )}

          {onOpenAuthSidebar && (
            <button
              type="button"
              onClick={() => onOpenAuthSidebar('login')}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                authSession?.unlocked
                  ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-sky-500/15 border-sky-400/45 text-sky-200 hover:bg-sky-500/25'
              }`}
            >
              {authSession?.unlocked ? (
                <>
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{authSession.fullName || authSession.operatorName}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-sky-300" />
                  <span>{isBn ? 'লগইন' : 'Login'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* EXCLUSIVE VIEW LOGIC:
          - If a module was tapped in launcher mode -> show ONLY that clicked module's details (hide everything else).
          - Otherwise -> show ONLY the Circular ERP Hub wheel (clean, uncluttered, no stacked matrices). */}
      {mode === 'launcher' && focusedItem ? (
        renderExclusiveDetailPanel(focusedItem)
      ) : (
        <div className="relative z-10 space-y-4">
          {/* Responsive 4-Card Summary Widgets (Mobile 1-col -> Tablet 2-col -> Desktop 4-col) */}
          {mode === 'launcher' && (
            <section aria-label="Dashboard summary widgets" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* Widget 1: OLT & ONU Status */}
              <button
                type="button"
                onClick={() => onSelectSystem(canProfileAccessTab(activeProfile, 'onu') ? 'onu' : 'overview')}
                className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-emerald-500/45 p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{isBn ? 'অনলাইন ONU' : 'ONUs Online'}</span>
                  <Server className="w-4 h-4 text-emerald-400 shrink-0" />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-xl font-bold font-mono text-white">
                    {oltMetrics.online}
                    <span className="text-xs font-normal text-slate-400">/{oltMetrics.total}</span>
                  </span>
                  <span className="text-[11px] font-mono text-emerald-400">
                    PON {oltMetrics.ponUp}/{oltMetrics.ponTotal} Up
                  </span>
                </div>
                <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                  {oltMetrics.los > 0
                    ? `${oltMetrics.los} LOS · ${oltMetrics.offline} Offline`
                    : `${oltMetrics.offline} Offline · ${oltMetrics.pendingAuth} Pending`}
                </div>
              </button>

              {/* Widget 2: Subscribers & Billing */}
              <button
                type="button"
                onClick={() => onSelectSystem(canProfileAccessTab(activeProfile, 'customers') ? 'customers' : 'overview')}
                className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-sky-500/45 p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{isBn ? 'গ্রাহক ও বিলিং' : 'Active Subscribers'}</span>
                  <Users className="w-4 h-4 text-sky-400 shrink-0" />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-xl font-bold font-mono text-white">
                    {billingMetrics.online}
                    <span className="text-xs font-normal text-slate-400">/{billingMetrics.total}</span>
                  </span>
                  <span className="text-[11px] font-mono text-sky-300">
                    {billingMetrics.active} Active
                  </span>
                </div>
                <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                  {canViewFinancials
                    ? `${billingMetrics.due} Due · ৳${billingMetrics.collectionToday.toLocaleString()} Today`
                    : `${billingMetrics.due} Due · ${billingMetrics.openTickets} Tickets`}
                </div>
              </button>

              {/* Widget 3: Aggregate Traffic & Optical Health */}
              <button
                type="button"
                onClick={() => onSelectSystem(canProfileAccessTab(activeProfile, 'bandwidth') ? 'bandwidth' : 'overview')}
                className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-cyan-500/45 p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{isBn ? 'লাইভ ট্রাফিক' : 'Live Throughput'}</span>
                  <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-xl font-bold font-mono text-white">
                    {(rxTrafficMbps + txTrafficMbps).toFixed(0)}
                    <span className="text-xs font-normal text-slate-400"> Mbps</span>
                  </span>
                  <span className="text-[11px] font-mono text-cyan-300">
                    SFP {sfpMetrics.upCount}/{sfpMetrics.total}
                  </span>
                </div>
                <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                  ↓{rxTrafficMbps.toFixed(1)}M · ↑{txTrafficMbps.toFixed(1)}M ·{' '}
                  {typeof temperatureC === 'number' && Number.isFinite(temperatureC)
                    ? `${temperatureC.toFixed(1)}°C`
                    : 'Normal'}
                </div>
              </button>

              {/* Widget 4: Alarms & Field Operations */}
              <button
                type="button"
                onClick={() =>
                  onSelectSystem(
                    canProfileAccessTab(activeProfile, 'field-staff') ? 'field-staff' : 'overview'
                  )
                }
                className="rounded-xl bg-[#0D1426] hover:bg-[#111B33] border border-slate-800 hover:border-amber-500/45 p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span>{isBn ? 'অ্যালার্ম ও ফিল্ড কাজ' : 'Alerts & Field Ops'}</span>
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts > 0
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }`}
                  />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span
                    className={`text-xl font-bold font-mono ${
                      complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts > 0
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts}
                    <span className="text-xs font-normal text-slate-400">
                      {' '}
                      {isBn ? 'অ্যালার্ম' : 'Alerts'}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-300">
                    {complaintMetrics.openFieldCount} Open Tasks
                  </span>
                </div>
                <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums truncate">
                  Audit Fail {auditorMetrics.failCount} · Resolved {complaintMetrics.resolvedCount}
                </div>
              </button>
            </section>
          )}

          {/* Desktop & Tablet Precision Radial ERP Command Wheel */}
          <div
            className={`relative hidden sm:block mx-auto ${
              compact ? 'max-w-[580px] h-[460px]' : 'max-w-[780px] h-[560px]'
            }`}
          >
            {/* Precision Concentric Circular HUD & Segmented Ring (inspired by ERP HUD) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 400 400"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[78%] h-[78%]"
            >
              <defs>
                <radialGradient id="erpCoreGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(56, 189, 248, 0.25)" />
                  <stop offset="65%" stopColor="rgba(14, 165, 233, 0.08)" />
                  <stop offset="100%" stopColor="rgba(14, 165, 233, 0)" />
                </radialGradient>
              </defs>

              <circle cx="200" cy="200" r="196" fill="url(#erpCoreGlow)" />
              <circle
                cx="200"
                cy="200"
                r="196"
                fill="none"
                stroke="rgba(56, 189, 248, 0.2)"
                strokeWidth="1"
              />
              {/* Segmented outer gauge ticks */}
              {hudTicks.map((t) => (
                <line
                  key={t.idx}
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke={t.isMajor ? 'rgba(56, 189, 248, 0.55)' : 'rgba(56, 189, 248, 0.22)'}
                  strokeWidth={t.isMajor ? '1.8' : '1'}
                />
              ))}
              {/* Dashed middle orbital ring */}
              <circle
                cx="200"
                cy="200"
                r="152"
                fill="none"
                stroke="rgba(56, 189, 248, 0.34)"
                strokeWidth="1.2"
                strokeDasharray="5 6"
              />
              {/* Inner glowing ring */}
              <circle
                cx="200"
                cy="200"
                r="102"
                fill="none"
                stroke="rgba(56, 189, 248, 0.48)"
                strokeWidth="2"
              />
              {/* Active spoke line to hovered node */}
              {ringItems.map((item, idx) => {
                const angleRad = ((-90 + (idx * 360) / ringItems.length) * Math.PI) / 180;
                const x1 = 200 + 102 * Math.cos(angleRad);
                const y1 = 200 + 102 * Math.sin(angleRad);
                const x2 = 200 + 152 * Math.cos(angleRad);
                const y2 = 200 + 152 * Math.sin(angleRad);
                const active = hoveredTab === item.id || selectedTab === item.id;
                const modTheme = ERP_MODULE_THEMES[item.id];
                return (
                  <line
                    key={item.id}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={active ? modTheme.accentHex : 'rgba(56, 189, 248, 0.22)'}
                    strokeWidth={active ? '2.4' : '1.1'}
                  />
                );
              })}
            </svg>

            {/* Center Glowing ERP Core */}
            <div
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-40 h-40 sm:w-44 sm:h-44 rounded-full bg-gradient-to-b from-[#0E2247] via-[#091530] to-[#060D1E] border-2 flex flex-col items-center justify-center text-center p-4 transition-all"
              style={{
                borderColor: hoveredItem
                  ? ERP_MODULE_THEMES[hoveredItem.id].accentHex
                  : 'rgba(56, 189, 248, 0.65)',
                boxShadow: hoveredItem
                  ? `0 0 58px ${ERP_MODULE_THEMES[hoveredItem.id].glowRgba}`
                  : '0 0 55px rgba(14, 165, 233, 0.28)',
              }}
            >
              {hoveredItem ? (
                <>
                  <span
                    className={`text-[10px] font-mono tracking-[0.14em] uppercase ${
                      ERP_MODULE_THEMES[hoveredItem.id].badgeTextClass
                    }`}
                  >
                    {isBn ? 'খুলতে চাপ দিন' : 'Tap to Open'}
                  </span>
                  <span className="font-display text-base font-bold text-white leading-snug mt-1 line-clamp-2">
                    {getErpNavLabel(hoveredItem.id, lang)}
                  </span>
                  <span className="text-[10.5px] text-slate-300 mt-1 line-clamp-2">
                    {isBn ? MODULE_DESCRIPTIONS[hoveredItem.id].bn : MODULE_DESCRIPTIONS[hoveredItem.id].en}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] font-mono tracking-[0.18em] text-cyan-300 uppercase">
                    {hostname}
                  </span>
                  <span className="font-display text-4xl font-extrabold tracking-tight bg-gradient-to-r from-cyan-300 via-sky-200 to-emerald-300 bg-clip-text text-transparent leading-none mt-1">
                    ERP
                  </span>
                  <span className="text-[11px] font-semibold tracking-[0.12em] text-emerald-300 uppercase mt-1">
                    OLT System
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-400 tabular-nums mt-1.5">
                    {mode === 'login'
                      ? isBn
                        ? 'সাইন-ইন প্রস্তুত'
                        : 'Sign-In Ready'
                      : `${onlineOnuCount}/${totalOnuCount} ONU · ${customerCount}`}
                  </span>
                </>
              )}
            </div>

            {/* Radial Module Nodes Around the Ring */}
            {ringItems.map((item, idx) => {
              const Icon = item.icon;
              const modTheme = ERP_MODULE_THEMES[item.id];
              const portalLogoKey = getPortalForNavTab(item.id);
              const angleDeg = -90 + (idx * 360) / ringItems.length;
              const angleRad = (angleDeg * Math.PI) / 180;
              const cos = Math.cos(angleRad);
              const sin = Math.sin(angleRad);
              const leftPct = 50 + radiusPct * cos;
              const topPct = 50 + radiusPct * sin;

              const isSelected = mode === 'login' ? selectedTab === item.id : hoveredTab === item.id;
              const badge = getBadgeForTab(item.id);
              const label = isBn ? item.shortBn : item.shortEn;

              let labelPositionClass = 'top-full mt-2 left-1/2 -translate-x-1/2 text-center';
              if (sin < -0.78) {
                labelPositionClass = 'bottom-full mb-2 left-1/2 -translate-x-1/2 text-center';
              } else if (sin > 0.78) {
                labelPositionClass = 'top-full mt-2 left-1/2 -translate-x-1/2 text-center';
              } else if (cos >= 0.25) {
                labelPositionClass = 'left-full ml-2.5 top-1/2 -translate-y-1/2 text-left';
              } else if (cos <= -0.25) {
                labelPositionClass = 'right-full mr-2.5 top-1/2 -translate-y-1/2 text-right';
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNodeTap(item.id)}
                  onMouseEnter={() => setHoveredTab(item.id)}
                  onMouseLeave={() => setHoveredTab((curr) => (curr === item.id ? null : curr))}
                  onFocus={() => setHoveredTab(item.id)}
                  onBlur={() => setHoveredTab((curr) => (curr === item.id ? null : curr))}
                  title={
                    item.id === 'bandwidth' && bandwidthAlertCount > 0
                      ? bandwidthAlertTitle || label
                      : getErpNavLabel(item.id, lang)
                  }
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className="group absolute -translate-x-1/2 -translate-y-1/2 focus-visible:outline-none cursor-pointer"
                >
                  <div
                    style={
                      isSelected
                        ? { boxShadow: `0 0 26px ${modTheme.glowRgba}`, borderColor: modTheme.accentHex }
                        : { boxShadow: `0 0 14px -4px ${modTheme.glowRgba}` }
                    }
                    className={`relative w-12 h-12 rounded-2xl flex items-center justify-center border transition-transform duration-150 ${
                      isSelected
                        ? `${modTheme.iconBgClass} text-white scale-110`
                        : badge?.tone === 'rose'
                        ? 'bg-[#1F1226] text-rose-300 border-rose-400/70 group-hover:scale-105 group-hover:border-rose-300'
                        : `${modTheme.iconBgClass} ${modTheme.iconTextClass} ${modTheme.borderClass} group-hover:scale-105`
                    }`}
                  >
                    {portalLogoKey ? (
                      <PortalBrandLogo portal={portalLogoKey} size="sm" />
                    ) : (
                      <Icon className="w-5 h-5" />
                    )}
                    {badge && (
                      <span
                        className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-bold tabular-nums flex items-center justify-center ${
                          badge.tone === 'rose'
                            ? 'bg-rose-500 text-white'
                            : badge.tone === 'emerald'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-amber-500 text-slate-950'
                        }`}
                      >
                        {badge.count}
                      </span>
                    )}
                  </div>

                  <span
                    className={`absolute whitespace-nowrap px-2.5 py-0.5 rounded-lg text-[11px] font-medium border transition-colors ${labelPositionClass} ${
                      isSelected
                        ? `bg-[#0C1933] ${modTheme.borderClass} ${modTheme.badgeTextClass} font-semibold`
                        : 'bg-[#080F1E]/95 border-slate-800 text-slate-200 group-hover:border-cyan-400/60 group-hover:text-white'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mobile ERP Core + Clean 3-Column Tap Grid (< 640px) */}
          <div className="sm:hidden space-y-3.5">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0E1E3D] via-[#0B1730] to-[#081226] border border-cyan-500/40 px-4 py-3.5 flex items-center justify-between gap-3">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-400 via-cyan-400 to-violet-400"
              />
              <div className="min-w-0">
                <div className="text-[10px] font-mono tracking-[0.16em] text-cyan-300 uppercase">
                  {hostname}
                </div>
                <div className="font-display text-xl font-extrabold tracking-tight text-white mt-0.5">
                  ERP OLT System
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isBn
                    ? 'যেকোনো আইকনে চাপ দিন — শুধু তার বিস্তারিত দেখাবে'
                    : 'Tap any module to view only its details'}
                </div>
              </div>
              <div className="w-12 h-12 rounded-2xl bg-[#070E20] border border-cyan-400/55 flex items-center justify-center shrink-0 overflow-hidden shadow-[0_0_20px_-5px_rgba(34,211,238,0.55)]">
                <img
                  src="/icon-192.png"
                  alt="ERP"
                  className="w-10 h-10 rounded-xl object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {ringItems.map((item) => {
                const Icon = item.icon;
                const modTheme = ERP_MODULE_THEMES[item.id];
                const portalLogoKey = getPortalForNavTab(item.id);
                const isSelected = mode === 'login' && selectedTab === item.id;
                const badge = getBadgeForTab(item.id);
                const label = isBn ? item.shortBn : item.shortEn;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNodeTap(item.id)}
                    className={`relative overflow-hidden min-h-[86px] rounded-2xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1.5 text-center transition-transform duration-150 active:scale-[0.97] cursor-pointer ${
                      isSelected
                        ? `${modTheme.iconBgClass} ${modTheme.borderClass} text-white`
                        : badge?.tone === 'rose'
                        ? 'bg-rose-500/10 border-rose-400/50 text-rose-200'
                        : `bg-[#080F1E] ${modTheme.borderClass} text-slate-200 hover:bg-[#0D162B]`
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${modTheme.gradientClass}`}
                    />
                    {badge && (
                      <span
                        className={`absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-mono font-bold tabular-nums flex items-center justify-center ${
                          badge.tone === 'rose'
                            ? 'bg-rose-500 text-white'
                            : badge.tone === 'emerald'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-amber-500 text-slate-950'
                        }`}
                      >
                        {badge.count}
                      </span>
                    )}
                    {portalLogoKey ? (
                      <PortalBrandLogo portal={portalLogoKey} size="sm" className="w-9 h-9" />
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center border ${modTheme.iconBgClass} ${modTheme.iconTextClass} ${modTheme.borderClass}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                    )}
                    <span className="text-[11px] font-medium leading-tight truncate max-w-full">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {mode === 'launcher' && (
            <p className="hidden sm:block text-center text-xs text-slate-400">
              {isBn
                ? 'যেকোনো আইকনের ওপর চাপ দিন — শুধু সেই সেকশনের বিস্তারিত দেখাবে, বাকিগুলো লুকানো থাকবে।'
                : 'Select any icon on the ERP ring to view only that module’s details.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
