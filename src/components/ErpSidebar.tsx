import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Compass,
  Cpu,
  ExternalLink,
  GitBranch,
  Globe,
  Link2,
  Lock,
  LogOut,
  Menu,
  Moon,
  Network,
  RefreshCw,
  Save,
  Sun,
  User,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AutoSyncConfig, NavTab } from '../types/olt';
import { ERP_NAV_ITEMS } from '../utils/navItems';
import type { AppSessionRole } from '../utils/oltAuth';
import type { AppTheme } from '../utils/theme';
import { PWAInstallButton } from './PWAInstallButton';

interface ErpSidebarProps {
  activeTab: NavTab;
  showErpHub: boolean;
  onSelectTab: (tab: NavTab) => void;
  onOpenErpHub: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  lang: 'en' | 'bn';
  onToggleLang: () => void;
  theme: AppTheme;
  onToggleTheme: () => void;
  hostname: string;
  mgmtIp: string;
  oltPortalUrl: string;
  unsavedChanges: boolean;
  onSaveConfig: () => void;
  livePolling: boolean;
  onToggleLivePolling: () => void;
  onOpenRebootModal: () => void;
  onOpenFiberAudit: () => void;
  onOpenTopologyMap?: () => void;
  onOpenCableRoutes?: () => void;
  onOpenSplitters?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenWebLinks?: () => void;
  primaryCustomerUrl?: string;
  operatorName?: string;
  fullName?: string;
  sessionRole?: AppSessionRole;
  onLockApp?: () => void;
  bandwidthAlertCount?: number;
  bandwidthAlertTitle?: string;
  pendingFieldTaskCount?: number;
  pendingAuthorizationCount?: number;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  autoSyncConfig?: AutoSyncConfig;
  onOpenSyncModal?: () => void;
  onTriggerSyncNow?: () => void;
  firebaseUserEmail?: string | null;
  onSignInFirebase?: () => void;
  onSignOutFirebase?: () => void;
}

export const ErpSidebar: React.FC<ErpSidebarProps> = React.memo(({
  activeTab,
  showErpHub,
  onSelectTab,
  onOpenErpHub,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  hostname,
  mgmtIp,
  oltPortalUrl,
  unsavedChanges,
  onSaveConfig,
  livePolling,
  onToggleLivePolling,
  onOpenRebootModal,
  onOpenFiberAudit,
  onOpenTopologyMap,
  onOpenCableRoutes,
  onOpenSplitters,
  onOpenDriveBackup,
  onOpenWebLinks,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  operatorName = 'adminisp',
  fullName,
  sessionRole = 'admin',
  onLockApp,
  bandwidthAlertCount = 0,
  bandwidthAlertTitle,
  pendingFieldTaskCount = 0,
  pendingAuthorizationCount = 0,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  autoSyncConfig,
  onOpenSyncModal,
  onTriggerSyncNow,
  firebaseUserEmail,
  onSignInFirebase,
  onSignOutFirebase,
}) => {
  const [syncOpen, setSyncOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const oltFailed =
    autoSyncConfig?.lastOltStatus === 'blocked' ||
    autoSyncConfig?.lastOltStatus === 'auth-error';
  const billingFailed =
    autoSyncConfig?.lastBillingStatus === '2fa' ||
    autoSyncConfig?.lastBillingStatus === 'auth-error';
  const hasSyncFailure = Boolean(oltFailed || billingFailed || autoSyncConfig?.lastError);
  const isSyncHealthy = Boolean(autoSyncEnabled && !hasSyncFailure);

  const handleSave = () => {
    onSaveConfig();
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const renderNavBody = (mode: 'desktop' | 'mobile-rail' | 'mobile-drawer') => {
    const isRail = mode === 'mobile-rail' || (mode === 'desktop' && collapsed);
    const isDrawer = mode === 'mobile-drawer';

    return (
      <div className="flex flex-col h-full bg-[#090D24] border-r border-[#232B59] text-slate-100 select-none">
        {/* ERP OLT SYSTEM Brand Header */}
        <div
          className={`h-14 ${
            isRail ? 'px-1.5 justify-center' : 'px-3 justify-between'
          } flex items-center gap-2 border-b border-[#202754] shrink-0`}
        >
          {!isRail && (
            <button
              type="button"
              onClick={() => {
                onOpenErpHub();
                if (isDrawer) onCloseMobile();
              }}
              title="ERP OLT SYSTEM Hub"
              className="flex items-center gap-2.5 min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md px-1 py-0.5"
            >
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/25 to-blue-600/30 border border-cyan-400/50 flex items-center justify-center shrink-0">
                <svg width="20" height="14" viewBox="0 0 36 26" fill="none" aria-hidden="true">
                  <path
                    d="M14 2L3 13L14 24L18.5 19.5L12 13L18.5 6.5L14 2Z"
                    fill="url(#side_cdata_orange)"
                  />
                  <path
                    d="M21 5L14 12L21 19L24.5 15.5L21 12L24.5 8.5L21 5Z"
                    fill="#38BDF8"
                  />
                  <defs>
                    <linearGradient id="side_cdata_orange" x1="3" y1="2" x2="18.5" y2="24" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#FB923C" />
                      <stop offset="1" stopColor="#EA580C" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>
              <div className="min-w-0 text-left">
                <div className="text-xs font-extrabold tracking-wider text-white whitespace-nowrap truncate">
                  ERP OLT SYSTEM
                </div>
                <div className="text-[10px] font-mono text-cyan-300/80 whitespace-nowrap truncate">
                  {hostname} · {mgmtIp}
                </div>
              </div>
            </button>
          )}

          {isDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close ERP Sidebar"
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          ) : mode === 'mobile-rail' ? (
            <button
              type="button"
              onClick={onOpenMobile}
              title="Expand ERP OLT SYSTEM Sidebar"
              aria-label="Expand ERP OLT SYSTEM Sidebar"
              className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/25 border border-cyan-400/45 flex items-center justify-center text-cyan-200 hover:text-white cursor-pointer shrink-0"
            >
              <Menu className="w-4.5 h-4.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? 'Expand ERP OLT SYSTEM Sidebar' : 'Collapse ERP OLT SYSTEM Sidebar'}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Scrollable Sidebar Body: ERP Hub + OLT Modules + System Controls (Former Top Bar) */}
        <div className={`flex-1 overflow-y-auto ${isRail ? 'px-1.5' : 'px-2.5'} py-2.5 space-y-3`}>
          {/* ERP Start Hub Button */}
          <div>
            <button
              type="button"
              onClick={() => {
                onOpenErpHub();
                if (isDrawer) onCloseMobile();
              }}
              title={lang === 'bn' ? 'ERP OLT সিস্টেম হাব' : 'ERP OLT System Hub'}
              className={`w-full flex items-center ${
                isRail ? 'justify-center px-1.5' : 'justify-between px-3'
              } py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                showErpHub
                  ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100'
                  : 'bg-[#0E173A] border-[#253066] text-cyan-200 hover:border-cyan-400/50 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                {!isRail && (
                  <span className="truncate">
                    {lang === 'bn' ? 'ERP সিস্টেম হাব' : 'ERP System Hub'}
                  </span>
                )}
              </span>
            </button>
          </div>

          {/* Primary OLT Modules */}
          <nav aria-label="ERP OLT System Navigation" className="space-y-1">
            {!isRail && (
              <div className="px-2 pb-0.5 text-[10.5px] font-semibold text-slate-400 tracking-wide">
                {lang === 'bn' ? 'OLT ও নেটওয়ার্ক সিস্টেম' : 'OLT & Network Modules'}
              </div>
            )}
            {ERP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = !showErpHub && activeTab === item.id;
              const hasBwAlert = item.id === 'bandwidth' && bandwidthAlertCount > 0;
              const hasFieldJobs = item.id === 'field-staff' && pendingFieldTaskCount > 0;
              const hasPendingAuth = item.id === 'deployment' && pendingAuthorizationCount > 0;
              const label = lang === 'en' ? item.labelEn : item.labelBn;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    if (isDrawer) onCloseMobile();
                  }}
                  title={
                    hasBwAlert
                      ? bandwidthAlertTitle || label
                      : hasPendingAuth
                      ? `${label} (${pendingAuthorizationCount} Pending Auth)`
                      : label
                  }
                  className={`relative w-full flex items-center ${
                    isRail ? 'justify-center px-1.5' : 'justify-between px-3'
                  } py-2 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    isActive
                      ? 'bg-cyan-500/18 text-white border border-cyan-400/50'
                      : hasBwAlert
                      ? 'text-rose-200 hover:bg-rose-500/10 border border-transparent'
                      : 'text-[#A6B0D6] hover:text-white hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        hasBwAlert
                          ? 'text-rose-400'
                          : hasFieldJobs
                          ? 'text-emerald-400'
                          : hasPendingAuth
                          ? 'text-amber-400'
                          : isActive
                          ? 'text-cyan-300'
                          : 'text-[#7F8AB8]'
                      }`}
                    />
                    {!isRail && <span className="truncate">{label}</span>}
                  </span>

                  {!isRail && hasBwAlert && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 text-[10px] font-mono font-bold tabular-nums">
                      {bandwidthAlertCount}
                    </span>
                  )}
                  {!isRail && hasFieldJobs && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-mono font-bold tabular-nums">
                      {pendingFieldTaskCount}
                    </span>
                  )}
                  {!isRail && !hasBwAlert && !hasFieldJobs && hasPendingAuth && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[10px] font-mono font-bold tabular-nums">
                      {pendingAuthorizationCount}
                    </span>
                  )}
                  {isRail && hasBwAlert && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  )}
                  {isRail && !hasBwAlert && hasFieldJobs && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400" />
                  )}
                  {isRail && !hasBwAlert && !hasFieldJobs && hasPendingAuth && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sync Status & Cloud Connectivity (Moved from Top Bar) */}
          <div className="pt-2 border-t border-[#1E2652] space-y-1.5">
            {!isRail && (
              <div className="px-2 pb-0.5 text-[10.5px] font-semibold text-slate-400 tracking-wide">
                {lang === 'bn' ? 'সিঙ্ক ও কন্ট্রোল' : 'Sync & Controls'}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (mode === 'mobile-rail') {
                  onOpenMobile();
                  setSyncOpen(true);
                } else if (isRail) {
                  onToggleCollapse();
                  setSyncOpen(true);
                } else {
                  setSyncOpen((v) => !v);
                }
              }}
              title="Sync Status & Connectivity Troubleshooting"
              className={`w-full flex items-center ${
                isRail ? 'justify-center px-1.5' : 'justify-between px-3'
              } py-2 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer border whitespace-nowrap ${
                hasSyncFailure
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 hover:bg-rose-500/30'
                  : isSyncHealthy
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-[#121B42] border-[#29356E] text-slate-300 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {hasSyncFailure ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 animate-pulse shrink-0" />
                ) : (
                  <span className="relative flex h-2 w-2 shrink-0">
                    {isSyncHealthy && (
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-85" />
                    )}
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ${
                        autoSyncing
                          ? 'bg-cyan-400'
                          : isSyncHealthy
                          ? 'bg-emerald-400'
                          : 'bg-slate-400'
                      }`}
                    />
                  </span>
                )}
                {!isRail && (
                  <span className="truncate">
                    {autoSyncing
                      ? 'Syncing...'
                      : hasSyncFailure
                      ? 'Sync Alert'
                      : isSyncHealthy
                      ? `Sync OK (${autoSyncIntervalSec}s)`
                      : 'Sync Status'}
                  </span>
                )}
              </span>
              {!isRail && (
                <ChevronDown
                  className={`w-3.5 h-3.5 opacity-75 transition-transform ${
                    syncOpen ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>

            {!isRail && syncOpen && (
              <div className="rounded-xl bg-[#0D1536] border border-[#2B3775] p-2.5 space-y-2 text-[11px]">
                <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9E97C8]">
                  <span className="truncate">
                    Last: {autoSyncConfig?.lastSyncedAt || 'Never'}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-semibold ${
                      hasSyncFailure
                        ? 'bg-rose-500/20 text-rose-300'
                        : isSyncHealthy
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-500/20 text-slate-300'
                    }`}
                  >
                    {hasSyncFailure ? 'Attention' : isSyncHealthy ? 'Healthy' : 'Paused'}
                  </span>
                </div>

                <div className="space-y-1 font-mono text-[10.5px]">
                  <div className="flex items-center justify-between rounded bg-[#070B1E] px-2 py-1 border border-[#1E2758]">
                    <span className="text-[#9E97C8]">OLT</span>
                    <span
                      className={
                        oltFailed
                          ? 'text-rose-300 font-semibold'
                          : autoSyncConfig?.lastOltStatus === 'ok'
                          ? 'text-emerald-300 font-semibold'
                          : 'text-slate-300'
                      }
                    >
                      {autoSyncConfig?.lastOltStatus || 'idle'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded bg-[#070B1E] px-2 py-1 border border-[#1E2758]">
                    <span className="text-[#9E97C8]">Billing</span>
                    <span
                      className={
                        billingFailed
                          ? 'text-rose-300 font-semibold'
                          : autoSyncConfig?.lastBillingStatus === 'ok'
                          ? 'text-emerald-300 font-semibold'
                          : 'text-slate-300'
                      }
                    >
                      {autoSyncConfig?.lastBillingStatus || 'idle'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {onTriggerSyncNow && (
                    <button
                      type="button"
                      onClick={() => onTriggerSyncNow()}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${autoSyncing ? 'animate-spin' : ''}`} />
                      <span>Retry</span>
                    </button>
                  )}
                  {onOpenSyncModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSyncModal();
                        if (isDrawer) onCloseMobile();
                      }}
                      className="flex-1 px-2 py-1.5 rounded-lg bg-[#1A2458] hover:bg-[#233175] text-cyan-200 border border-[#324296] font-semibold cursor-pointer"
                    >
                      Setup
                    </button>
                  )}
                </div>

                {(onSignInFirebase || onSignOutFirebase) && (
                  <div className="pt-1.5 border-t border-[#1E2758] flex items-center justify-between gap-2 text-[10px]">
                    {firebaseUserEmail ? (
                      <>
                        <span className="text-emerald-300 font-mono truncate">
                          Cloud: {firebaseUserEmail}
                        </span>
                        <button
                          type="button"
                          onClick={onSignOutFirebase}
                          className="text-rose-300 hover:underline shrink-0 cursor-pointer"
                        >
                          Sign out
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[#9E97C8]">Cloud Sync</span>
                        <button
                          type="button"
                          onClick={() => onSignInFirebase?.()}
                          className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                        >
                          Connect
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quick System Controls Grid (Save, Live Polling, Language, Theme) */}
            {isRail ? (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={handleSave}
                  title={unsavedChanges ? 'Save running configuration to flash' : 'Configuration saved'}
                  className={`w-full flex items-center justify-center py-2 rounded-lg border transition-colors cursor-pointer ${
                    unsavedChanges
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                      : justSaved
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'border-transparent text-[#A6B0D6] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  {justSaved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onToggleLivePolling}
                  title={livePolling ? 'Live Telemetry Active' : 'Live Telemetry Paused'}
                  className={`w-full flex items-center justify-center py-2 rounded-lg transition-colors cursor-pointer ${
                    livePolling
                      ? 'text-cyan-300 hover:bg-white/[0.04]'
                      : 'text-[#7D75A8] hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <RefreshCw
                    className={`w-4 h-4 ${livePolling ? 'animate-spin' : ''}`}
                    style={{ animationDuration: '6s' }}
                  />
                </button>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  title={theme === 'dark' ? (lang === 'bn' ? 'লাইট মোড' : 'Light Mode') : (lang === 'bn' ? 'ডার্ক মোড' : 'Dark Mode')}
                  className="w-full flex items-center justify-center py-2 rounded-lg text-[#C4BEE8] hover:text-white hover:bg-white/[0.04] cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-indigo-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onToggleLang}
                  title={lang === 'en' ? 'বাংলায় দেখুন' : 'Switch to English'}
                  className="w-full flex items-center justify-center py-2 rounded-lg text-[#C4BEE8] hover:text-white hover:bg-white/[0.04] cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleSave}
                  title={unsavedChanges ? 'Save running config to flash' : 'Configuration saved'}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    unsavedChanges
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : justSaved
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-[#121B42] border-[#27326A] text-slate-200 hover:bg-[#19255A]'
                  }`}
                >
                  {justSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{justSaved ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleLivePolling}
                  title={livePolling ? 'Live Telemetry Active' : 'Live Telemetry Paused'}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    livePolling
                      ? 'bg-[#121B42] border-cyan-500/40 text-cyan-200 hover:bg-[#19255A]'
                      : 'bg-[#101536] border-[#252D5E] text-slate-400 hover:text-white'
                  }`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${livePolling ? 'animate-spin' : ''}`}
                    style={{ animationDuration: '6s' }}
                  />
                  <span>{livePolling ? 'Live' : 'Paused'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-[#121B42] border border-[#27326A] text-[11px] font-medium text-slate-200 hover:bg-[#19255A] cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-indigo-400" />
                  )}
                  <span>
                    {theme === 'dark'
                      ? lang === 'bn'
                        ? 'লাইট'
                        : 'Light'
                      : lang === 'bn'
                      ? 'ডার্ক'
                      : 'Dark'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onToggleLang}
                  title={lang === 'en' ? 'বাংলায় দেখুন' : 'Switch to English'}
                  className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-[#121B42] border border-[#27326A] text-[11px] font-medium text-slate-200 hover:bg-[#19255A] cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5 text-cyan-300" />
                  <span>{lang === 'en' ? 'BN' : 'EN'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Tools & External Portals (Moved from Top Bar) */}
          <div className="pt-2 border-t border-[#1E2652] space-y-1">
            {!isRail && (
              <div className="px-2 pb-0.5 text-[10.5px] font-semibold text-slate-400 tracking-wide">
                {lang === 'bn' ? 'দ্রুত টুলস ও পোর্টাল' : 'Tools & Portals'}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onOpenFiberAudit();
                if (isDrawer) onCloseMobile();
              }}
              title={lang === 'en' ? 'MAC Audit' : 'ফাইবার অডিট'}
              className={`w-full flex items-center ${
                isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
              } py-2 rounded-lg text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 cursor-pointer whitespace-nowrap`}
            >
              <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
              {!isRail && <span>{lang === 'en' ? 'MAC Audit' : 'ফাইবার অডিট'}</span>}
            </button>

            {onOpenTopologyMap && (
              <button
                type="button"
                onClick={() => {
                  onOpenTopologyMap();
                  if (isDrawer) onCloseMobile();
                }}
                title={lang === 'en' ? 'Visual Topology Map' : 'নেটওয়ার্ক টপোলজি ম্যাপ'}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 cursor-pointer whitespace-nowrap`}
              >
                <Network className="w-4 h-4 text-cyan-400 shrink-0" />
                {!isRail && (
                  <span>{lang === 'en' ? 'Topology Map' : 'টপোলজি ম্যাপ'}</span>
                )}
              </button>
            )}

            {onOpenCableRoutes && (
              <button
                type="button"
                onClick={() => {
                  onOpenCableRoutes();
                  if (isDrawer) onCloseMobile();
                }}
                title={lang === 'en' ? 'Office Optical Cable Info' : 'অফিস অপটিক্যাল ক্যাবল'}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-xs font-medium text-emerald-200 hover:bg-emerald-500/10 cursor-pointer whitespace-nowrap`}
              >
                <Cable className="w-4 h-4 text-emerald-400 shrink-0" />
                {!isRail && (
                  <span>{lang === 'en' ? 'Optical Cable Info' : 'অফিস অপটিক্যাল ক্যাবল'}</span>
                )}
              </button>
            )}

            {onOpenSplitters && (
              <button
                type="button"
                onClick={() => {
                  onOpenSplitters();
                  if (isDrawer) onCloseMobile();
                }}
                title={lang === 'en' ? 'Splitter Info' : 'স্প্লিটার তথ্য (ছবির মতন)'}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 cursor-pointer whitespace-nowrap`}
              >
                <GitBranch className="w-4 h-4 text-cyan-400 shrink-0" />
                {!isRail && (
                  <span>{lang === 'en' ? 'Splitter Info' : 'স্প্লিটার তথ্য (ছবির মতন)'}</span>
                )}
              </button>
            )}

            {onOpenDriveBackup && (
              <button
                type="button"
                onClick={() => {
                  onOpenDriveBackup();
                  if (isDrawer) onCloseMobile();
                }}
                title={lang === 'en' ? 'Drive Backup' : 'ড্রাইভ ব্যাকআপ'}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-xs font-medium text-sky-200 hover:bg-sky-500/10 cursor-pointer whitespace-nowrap`}
              >
                <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
                {!isRail && <span>{lang === 'en' ? 'Drive Backup' : 'ড্রাইভ ব্যাকআপ'}</span>}
              </button>
            )}

            <a
              href={primaryCustomerUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={lang === 'en' ? 'Customers Web' : 'কাস্টমার ওয়েব'}
              className={`w-full flex items-center ${
                isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
              } py-2 rounded-lg text-xs font-medium text-violet-200 hover:bg-violet-500/10 whitespace-nowrap`}
            >
              <ExternalLink className="w-4 h-4 text-violet-400 shrink-0" />
              {!isRail && <span>{lang === 'en' ? 'Customers Web' : 'কাস্টমার ওয়েব'}</span>}
            </a>

            {onOpenWebLinks && (
              <button
                type="button"
                onClick={() => {
                  onOpenWebLinks();
                  if (isDrawer) onCloseMobile();
                }}
                title={lang === 'en' ? 'App Link & Customer Links' : 'অ্যাপ ও কাস্টমার লিংক'}
                className={`w-full flex items-center ${
                  isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
                } py-2 rounded-lg text-xs font-medium text-emerald-200 hover:bg-emerald-500/10 cursor-pointer whitespace-nowrap`}
              >
                <Link2 className="w-4 h-4 text-emerald-400 shrink-0" />
                {!isRail && <span>{lang === 'en' ? 'App & Web Links' : 'অ্যাপ ও ওয়েব লিংক'}</span>}
              </button>
            )}

            {!isRail && (
              <div className="pt-1 flex justify-start">
                <PWAInstallButton variant="compact" />
              </div>
            )}
          </div>
        </div>

        {/* Footer: Operator Profile Menu + Lock / Logout */}
        <div className={`${isRail ? 'p-1.5' : 'p-2.5'} border-t border-[#202754] space-y-1.5 shrink-0`}>
          {!isRail && userMenuOpen && (
            <div className="rounded-xl bg-[#0D1536] border border-[#2B3775] p-1.5 space-y-1 text-[11px]">
              <div className="px-2 py-1 border-b border-[#1E2758] text-[10px] font-mono text-[#9E97C8]">
                IP: {mgmtIp} · {sessionRole === 'staff' ? 'Field Staff' : sessionRole === 'member' ? 'User Account' : 'SuperAdmin'}
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectTab('my-dashboard');
                  setUserMenuOpen(false);
                  if (isDrawer) onCloseMobile();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-cyan-300 hover:bg-white/[0.06] cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
                <span>{lang === 'bn' ? 'আমার ড্যাশবোর্ড' : 'My Dashboard'}</span>
              </button>
              <a
                href={oltPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-emerald-300 hover:bg-white/[0.06]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open OLT Web Login</span>
              </a>
              <a
                href="https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=320224#"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-violet-300 hover:bg-white/[0.06]"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Customer CID 320224</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  onSelectTab('maintenance');
                  setUserMenuOpen(false);
                  if (isDrawer) onCloseMobile();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-slate-200 hover:bg-white/[0.06] cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5 text-violet-400" />
                <span>System & Firmware Info</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenRebootModal();
                  setUserMenuOpen(false);
                  if (isDrawer) onCloseMobile();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Reboot OLT Chassis</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (mode === 'mobile-rail') {
                onOpenMobile();
                setUserMenuOpen(true);
              } else if (isRail) {
                onToggleCollapse();
                setUserMenuOpen(true);
              } else {
                setUserMenuOpen((v) => !v);
              }
            }}
            title={`${fullName || operatorName} (${hostname})`}
            className={`w-full flex items-center ${
              isRail ? 'justify-center px-1.5' : 'justify-between px-2.5'
            } py-1.5 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-300 to-violet-500 flex items-center justify-center text-[#130D3A] shrink-0">
                <User className="w-3.5 h-3.5" />
              </span>
              {!isRail && (
                <span className="text-xs font-medium text-slate-200 truncate">
                  {fullName || operatorName}
                </span>
              )}
            </span>
            {!isRail && (
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                  userMenuOpen ? 'rotate-180' : ''
                }`}
              />
            )}
          </button>

          {onLockApp && (
            <button
              type="button"
              onClick={() => {
                onLockApp();
                if (isDrawer) onCloseMobile();
              }}
              title={lang === 'en' ? 'Lock & Logout OLT' : 'লক ও লগআউট'}
              className={`w-full flex items-center ${
                isRail ? 'justify-center px-1.5' : 'gap-2.5 px-3'
              } py-2 rounded-lg text-xs font-medium text-amber-300 hover:bg-amber-500/10 cursor-pointer whitespace-nowrap`}
            >
              {isRail ? (
                <Lock className="w-4 h-4 shrink-0" />
              ) : (
                <>
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>{lang === 'en' ? 'Lock & Logout' : 'লক ও লগআউট'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Sidebar (Expanded w-64 or Collapsible Rail w-[68px]) */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 z-40 ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        {renderNavBody('desktop')}
      </aside>

      {/* Mobile & Tablet Persistent Left Icon Sidebar Rail (Always Visible on Left Side) */}
      <aside className="lg:hidden shrink-0 sticky top-0 h-screen w-12 sm:w-14 z-40">
        {renderNavBody('mobile-rail')}
      </aside>

      {/* Mobile / Tablet Expanded Slide-Over Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            {renderNavBody('mobile-drawer')}
          </aside>
        </div>
      )}
    </>
  );
});
