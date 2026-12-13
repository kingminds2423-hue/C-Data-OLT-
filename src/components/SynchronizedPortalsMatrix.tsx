import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Cable,
  Cloud,
  Columns2,
  Cpu,
  ExternalLink,
  GitBranch,
  GitCompareArrows,
  Globe,
  Layers,
  Link2,
  MessageSquareWarning,
  Network,
  Radio,
  Receipt,
  RefreshCw,
  Server,
  Sliders,
  Sparkles,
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
} from '../types/olt';
import { auditCableInfrastructure } from '../utils/opticalCableAuditEngine';
import { Lock } from 'lucide-react';

export type PortalSectionKey =
  | 'olt'
  | 'billing'
  | 'auditor'
  | 'complaints'
  | 'sfp'
  | 'other'
  | 'split';

interface SynchronizedPortalsMatrixProps {
  lang: 'en' | 'bn';
  hostname?: string;
  mgmtIp?: string;
  oltPortalUrl: string;
  primaryCustomerUrl: string;
  ports: OltPort[];
  onus: OnuDevice[];
  customers: CustomerProfile[];
  thresholds: PonThresholdConfig;
  billingSummary?: BillingPortalSummary | null;
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  fieldTasks?: FieldWorkOrder[];
  pendingAuthorizationCount?: number;
  temperatureC?: number;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  autoSyncConfig?: AutoSyncConfig;
  onTriggerSyncNow?: () => void;
  onOpenSyncModal?: () => void;
  onOpenPortalSection?: (section: PortalSectionKey) => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenFiberAudit?: () => void;
  onOpenTopologyMap?: () => void;
  onOpenCableRoutes?: () => void;
  onOpenSplitters?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenWebLinks?: () => void;
  allowedPortals?: Record<PortalPermissionKey, boolean>;
  canViewFinancials?: boolean;
  readOnly?: boolean;
}

export const SynchronizedPortalsMatrix: React.FC<SynchronizedPortalsMatrixProps> = ({
  lang,
  hostname = 'DIP-OLT-CORE',
  mgmtIp = '103.158.206.4',
  oltPortalUrl,
  primaryCustomerUrl,
  ports,
  onus,
  customers,
  thresholds,
  billingSummary = null,
  alarms = [],
  fiberHealthAlerts = [],
  fieldTasks = [],
  pendingAuthorizationCount = 0,
  temperatureC,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  autoSyncConfig,
  onTriggerSyncNow,
  onOpenSyncModal,
  onOpenPortalSection,
  onSelectTab,
  onOpenFiberAudit,
  onOpenTopologyMap,
  onOpenCableRoutes,
  onOpenSplitters,
  onOpenDriveBackup,
  onOpenWebLinks,
  allowedPortals,
  canViewFinancials = true,
  readOnly = false,
}) => {
  const isBn = lang === 'bn';
  const canSee = (key: PortalPermissionKey) => (allowedPortals ? Boolean(allowedPortals[key]) : true);

  const syncHealth = useMemo(() => {
    const oltFailed =
      autoSyncConfig?.lastOltStatus === 'blocked' ||
      autoSyncConfig?.lastOltStatus === 'auth-error';
    const billingFailed =
      autoSyncConfig?.lastBillingStatus === '2fa' ||
      autoSyncConfig?.lastBillingStatus === 'auth-error';
    const hasFailure = Boolean(oltFailed || billingFailed || autoSyncConfig?.lastError);
    return {
      oltOk: autoSyncConfig?.lastOltStatus === 'ok',
      billingOk: autoSyncConfig?.lastBillingStatus === 'ok',
      oltStatus: autoSyncConfig?.lastOltStatus || 'idle',
      billingStatus: autoSyncConfig?.lastBillingStatus || 'idle',
      hasFailure,
      healthy: Boolean(autoSyncEnabled && !hasFailure),
      lastSynced: autoSyncConfig?.lastSyncedAt || (isBn ? 'এখনও হয়নি' : 'Pending'),
    };
  }, [autoSyncConfig, autoSyncEnabled, isBn]);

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
    const ponPorts = ports.filter((p) => p.group === 'PON');
    const ponUp = ponPorts.filter((p) => p.status === 'Up').length;
    return {
      online,
      total: onus.length,
      los,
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
    const criticalField = openField.filter((t) => t.priority === 'critical' || t.priority === 'high');
    const resolvedField = fieldTasks.filter((t) => t.status === 'verified-resolved').length;
    const activeAlarms = alarms.filter((a) => !a.acknowledged).length;
    const activeFiberAlerts = fiberHealthAlerts.filter((a) => !a.acknowledged).length;
    return {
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
      total: sfpPorts.length,
      upCount,
      maxTemp,
      avgTx,
      hotOrWarn,
    };
  }, [ports]);

  const openPortal = (section: PortalSectionKey) => {
    if (onOpenPortalSection) {
      onOpenPortalSection(section);
    } else {
      onSelectTab('live-olt');
    }
  };

  return (
    <section
      aria-label="Synchronized Digital Portals Directory"
      className="relative z-10 rounded-xl bg-[#080D1A] border border-slate-800 p-4 sm:p-5 space-y-4"
    >
      {/* Unified Synchronized Telemetry Heartbeat Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-800">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              {syncHealth.healthy && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  autoSyncing
                    ? 'bg-sky-400'
                    : syncHealth.hasFailure
                    ? 'bg-amber-400'
                    : syncHealth.healthy
                    ? 'bg-emerald-400'
                    : 'bg-cyan-400'
                }`}
              />
            </span>
            <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-white">
              {isBn
                ? 'সিনক্রোনাইজড ডিজিটাল পোর্টাল কমান্ড সেন্টার'
                : 'Synchronized Digital Portals Matrix'}
            </h2>
            <span className="text-[11px] font-mono text-cyan-300 tabular-nums">
              {autoSyncing
                ? isBn
                  ? 'সিঙ্ক চলছে...'
                  : 'SYNCING...'
                : autoSyncEnabled
                ? `AUTO-SYNC ${autoSyncIntervalSec}S`
                : 'LIVE STATE'}
            </span>
          </div>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
            OLT: {syncHealth.oltStatus.toUpperCase()} · Billing:{' '}
            {syncHealth.billingStatus.toUpperCase()} · Fiber Audit: {auditorMetrics.totalLinks} links ·
            Complaints: {complaintMetrics.openFieldCount + complaintMetrics.billingTickets} open ·
            SFP: {sfpMetrics.upCount}/{sfpMetrics.total} up · Last: {syncHealth.lastSynced}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {readOnly && (
            <span className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>{isBn ? 'Search & View Only (Edit বন্ধ)' : 'Read-Only & Search'}</span>
            </span>
          )}
          {!readOnly && onTriggerSyncNow && (
            <button
              type="button"
              onClick={onTriggerSyncNow}
              disabled={autoSyncing}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
              <span>{isBn ? 'সব পোর্টাল সিঙ্ক' : 'Sync All Portals'}</span>
            </button>
          )}
          {!readOnly && onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-cyan-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{isBn ? 'সিঙ্ক সেটআপ' : 'Sync Setup'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openPortal('split')}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <Columns2 className="w-3.5 h-3.5 text-sky-300" />
            <span>{isBn ? 'সার্চ ও পোর্টাল হাব' : 'Search & Portals'}</span>
          </button>
        </div>
      </div>

      {/* 6 Separated Portal Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {/* 1. BILLING PORTAL */}
        {canSee('billing') && (
        <article className="rounded-xl bg-[#0D1426] border border-sky-500/30 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4 text-sky-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'বিলিং পোর্টাল' : 'Billing Portal'}
                    </h3>
                    <span className="text-[10px] font-mono text-sky-300">· CRM</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {primaryCustomerUrl}
                  </p>
                </div>
              </div>
              <a
                href={primaryCustomerUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open Billing Web in New Tab"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-sky-300 shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'সক্রিয়' : 'Active'}</div>
                <div className="text-base font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
                  {billingMetrics.active}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'অনলাইন' : 'Online'}</div>
                <div className="text-base font-bold font-mono text-sky-300 tabular-nums mt-0.5">
                  {billingMetrics.online}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'বকেয়া/মেয়াদ' : 'Due'}</div>
                <div className="text-base font-bold font-mono text-amber-300 tabular-nums mt-0.5">
                  {billingMetrics.due}
                </div>
              </div>
            </div>

            {canViewFinancials ? (
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-0.5">
                <span>
                  {isBn ? 'আজ আদায়:' : 'Today:'}{' '}
                  <strong className="text-emerald-300">
                    ৳{billingMetrics.collectionToday.toLocaleString()}
                  </strong>
                </span>
                <span>
                  {isBn ? 'মাস:' : 'Month:'}{' '}
                  <strong className="text-white">
                    ৳{billingMetrics.collectionMonth.toLocaleString()}
                  </strong>
                </span>
              </div>
            ) : (
              <div className="text-[11px] font-mono text-slate-500 pt-0.5">
                {isBn ? 'আর্থিক হিসাব Admin কর্তৃক সীমিত' : 'Financial summary hidden by Admin'}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => openPortal('billing')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isBn ? 'বিলিং পোর্টাল' : 'Open Billing Portal'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('customers')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-sky-300" />
              <span>{isBn ? 'গ্রাহক তালিকা' : 'Customers'}</span>
            </button>
          </div>
        </article>
        )}

        {/* 2. OLT PORTAL */}
        {canSee('olt') && (
        <article className="rounded-xl bg-[#0D1426] border border-emerald-500/30 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <Server className="w-4 h-4 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'OLT পোর্টাল' : 'OLT Portal'}
                    </h3>
                    <span className="text-[10px] font-mono text-emerald-300">· {hostname}</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {mgmtIp} · {oltPortalUrl}
                  </p>
                </div>
              </div>
              <a
                href={oltPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open OLT Web Login in New Tab"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-emerald-300 shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'অনলাইন ONU' : 'ONUs Up'}</div>
                <div className="text-base font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
                  {oltMetrics.online}/{oltMetrics.total}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'PON লিংক' : 'PON Up'}</div>
                <div className="text-base font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
                  {oltMetrics.ponUp}/{oltMetrics.ponTotal}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'LOS / ফল্ট' : 'LOS/Alert'}</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    oltMetrics.los > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {oltMetrics.los}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-0.5">
              <span>
                Temp:{' '}
                <strong className="text-white">
                  {temperatureC !== undefined ? `${temperatureC.toFixed(1)}°C` : '--'}
                </strong>
              </span>
              <span>
                Pending Auth:{' '}
                <strong
                  className={oltMetrics.pendingAuth > 0 ? 'text-amber-300' : 'text-slate-300'}
                >
                  {oltMetrics.pendingAuth}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => openPortal('olt')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Server className="w-3.5 h-3.5" />
              <span>{isBn ? 'OLT কনসোল' : 'Open OLT Portal'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('onu')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-300" />
              <span>ONU</span>
            </button>
          </div>
        </article>
        )}

        {/* 3. OPTICAL FIBER AUDITOR PORTAL */}
        {canSee('fiberAuditor') && (
        <article className="rounded-xl bg-[#0D1426] border border-cyan-500/35 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
                  <Cable className="w-4 h-4 text-cyan-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'অপটিক্যাল ফাইবার অডিটর' : 'Optical Fiber Auditor'}
                    </h3>
                    <span className="text-[10px] font-mono text-cyan-300">· OTDR-5500</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    1490nm · {auditorMetrics.totalLinks} audited fiber drops
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openPortal('auditor')}
                title="Open Quick Audit in Portals Workspace"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-cyan-300 cursor-pointer shrink-0 transition-colors"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">PASS</div>
                <div className="text-base font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
                  {auditorMetrics.passCount}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">WARN</div>
                <div className="text-base font-bold font-mono text-amber-300 tabular-nums mt-0.5">
                  {auditorMetrics.warnCount}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">FAIL / LOS</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    auditorMetrics.failCount > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {auditorMetrics.failCount}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-0.5">
              <span>
                Avg Excess Loss:{' '}
                <strong className="text-cyan-300">
                  {auditorMetrics.avgExcessLossDb.toFixed(2)} dB
                </strong>
              </span>
              <span>
                Core Conflicts:{' '}
                <strong
                  className={auditorMetrics.conflicts > 0 ? 'text-rose-300' : 'text-emerald-300'}
                >
                  {auditorMetrics.conflicts}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => onSelectTab('cable-auditor')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Cable className="w-3.5 h-3.5" />
              <span>{isBn ? 'ফাইবার অডিটর পোর্টাল' : 'Open Fiber Auditor'}</span>
            </button>
            <button
              type="button"
              onClick={() => openPortal('auditor')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isBn ? 'সামারি' : 'Live Feed'}</span>
            </button>
          </div>
        </article>
        )}

        {/* 4. COMPLAINT SYSTEM PORTAL */}
        {canSee('complaints') && (
        <article className="rounded-xl bg-[#0D1426] border border-amber-500/30 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                  <MessageSquareWarning className="w-4 h-4 text-amber-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'কমপ্লেইন ও টিকেট সিস্টেম' : 'Complaint System Portal'}
                    </h3>
                    <span className="text-[10px] font-mono text-amber-300">· DISPATCH</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {isBn
                      ? 'গ্রাহক অভিযোগ · ফিল্ড টিকেট · OLT অ্যালার্ম'
                      : 'Tickets · Field Dispatch · Live Fault Alarms'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openPortal('complaints')}
                title="Open Complaint Queue in Portals Workspace"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-amber-300 cursor-pointer shrink-0 transition-colors"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'ওপেন টিকেট' : 'Field Open'}</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    complaintMetrics.openFieldCount > 0 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {complaintMetrics.openFieldCount}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'অ্যালার্ম' : 'Alarms'}</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts > 0
                      ? 'text-rose-300'
                      : 'text-slate-200'
                  }`}
                >
                  {complaintMetrics.activeAlarms + complaintMetrics.activeFiberAlerts}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'বিলিং টিকেট' : 'Web Tickets'}</div>
                <div className="text-base font-bold font-mono text-sky-300 tabular-nums mt-0.5">
                  {complaintMetrics.billingTickets}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-0.5">
              <span>
                Priority High/Crit:{' '}
                <strong
                  className={
                    complaintMetrics.criticalCount > 0 ? 'text-rose-300' : 'text-slate-300'
                  }
                >
                  {complaintMetrics.criticalCount}
                </strong>
              </span>
              <span>
                Resolved:{' '}
                <strong className="text-emerald-300">{complaintMetrics.resolvedCount}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => onSelectTab('field-staff')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>{isBn ? 'কমপ্লেইন ও ফিল্ড হাব' : 'Complaint Hub'}</span>
            </button>
            <button
              type="button"
              onClick={() => openPortal('complaints')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
              <span>{isBn ? 'অভিযোগ কিউ' : 'Queue'}</span>
            </button>
          </div>
        </article>
        )}

        {/* 5. SFP OPTICAL TELEMETRY PORTAL */}
        {canSee('sfp') && (
        <article className="rounded-xl bg-[#0D1426] border border-teal-500/30 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-teal-500/15 border border-teal-400/35 flex items-center justify-center shrink-0">
                  <Activity className="w-4 h-4 text-teal-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'SFP অপটিক্যাল পোর্টাল' : 'SFP Telemetry Portal'}
                    </h3>
                    <span className="text-[10px] font-mono text-teal-300">· DOM</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {isBn
                      ? 'আপলিংক ও PON SFP Tx/Rx · তাপমাত্রা'
                      : 'Uplink & PON Optical Transceiver Diagnostics'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openPortal('sfp')}
                title="Open SFP Portal View"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-teal-300 cursor-pointer shrink-0 transition-colors"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'সচল SFP' : 'SFP Active'}</div>
                <div className="text-base font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
                  {sfpMetrics.upCount}/{sfpMetrics.total}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'গড় Tx' : 'Avg Tx'}</div>
                <div className="text-base font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
                  {sfpMetrics.avgTx !== null ? `${sfpMetrics.avgTx.toFixed(1)}` : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-2.5 py-2">
                <div className="text-[10px] text-slate-400">{isBn ? 'সর্বোচ্চ °C' : 'Max Temp'}</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    sfpMetrics.maxTemp !== null && sfpMetrics.maxTemp >= 60
                      ? 'text-amber-300'
                      : 'text-slate-200'
                  }`}
                >
                  {sfpMetrics.maxTemp !== null ? `${sfpMetrics.maxTemp.toFixed(0)}°C` : '--'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums pt-0.5">
              <span>Unit: dBm / °C / mA</span>
              <span>
                Alert Ports:{' '}
                <strong
                  className={sfpMetrics.hotOrWarn > 0 ? 'text-amber-300' : 'text-emerald-300'}
                >
                  {sfpMetrics.hotOrWarn}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => onSelectTab('sfp-telemetry')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-teal-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>{isBn ? 'SFP ডিসপ্লে খুলুন' : 'Open SFP Display'}</span>
            </button>
            <button
              type="button"
              onClick={() => openPortal('sfp')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5 text-teal-300" />
              <span>{isBn ? 'DOM কার্ড' : 'DOM Cards'}</span>
            </button>
          </div>
        </article>
        )}

        {/* 6. OTHER NETWORK & ADMIN PORTALS */}
        {canSee('otherPortals') && (
        <article className="rounded-xl bg-[#0D1426] border border-indigo-500/30 p-4 flex flex-col justify-between gap-3.5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-indigo-500/15 border border-indigo-400/35 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 text-indigo-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {isBn ? 'অন্যান্য পোর্টাল ও টুলস' : 'Other Network Portals'}
                    </h3>
                    <span className="text-[10px] font-mono text-indigo-300">· SUITE</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {isBn
                      ? 'টপোলজি · রুট · স্প্লিটার · ম্যাক · ড্রাইভ'
                      : 'Topology · Routes · Splitters · MAC · Cloud'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openPortal('other')}
                title="Open Other Portals Directory"
                className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-indigo-300 cursor-pointer shrink-0 transition-colors"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {onOpenTopologyMap && (
                <button
                  type="button"
                  onClick={onOpenTopologyMap}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
                >
                  <Network className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="truncate">{isBn ? 'টপোলজি ম্যাপ' : 'Topology Map'}</span>
                </button>
              )}
              {onOpenCableRoutes && (
                <button
                  type="button"
                  onClick={onOpenCableRoutes}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
                >
                  <Cable className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate">{isBn ? 'ক্যাবল রুট' : 'Cable Routes'}</span>
                </button>
              )}
              {onOpenSplitters && (
                <button
                  type="button"
                  onClick={onOpenSplitters}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
                >
                  <GitBranch className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="truncate">{isBn ? 'স্প্লিটার তথ্য' : 'Splitters'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectTab('mac-matching')}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">{isBn ? 'ম্যাক ম্যাচিং' : 'MAC Match'}</span>
              </button>
              {onOpenDriveBackup && (
                <button
                  type="button"
                  onClick={onOpenDriveBackup}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
                >
                  <Cloud className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="truncate">{isBn ? 'ড্রাইভ ব্যাকআপ' : 'Drive Backup'}</span>
                </button>
              )}
              {onOpenWebLinks && (
                <button
                  type="button"
                  onClick={onOpenWebLinks}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer transition-colors text-left truncate"
                >
                  <Link2 className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                  <span className="truncate">{isBn ? 'ওয়েব লিংক' : 'Web Links'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-800/90">
            <button
              type="button"
              onClick={() => openPortal('other')}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{isBn ? 'সব পোর্টাল ডিরেক্টরি' : 'All Other Portals'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('ai-intelligence')}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              <span>AI Ops</span>
            </button>
          </div>
        </article>
        )}
      </div>
    </section>
  );
};
