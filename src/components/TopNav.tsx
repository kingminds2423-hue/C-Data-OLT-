import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  Cloud,
  Compass,
  Cpu,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Save,
  User,
  Users,
  Wrench,
} from 'lucide-react';
import { AutoSyncConfig, NavTab } from '../types/olt';
import { getErpNavLabel } from '../utils/navItems';
import { PWAInstallButton } from './PWAInstallButton';

interface TopNavProps {
  activeTab: NavTab;
  showErpHub: boolean;
  onSelectTab: (tab: NavTab) => void;
  onOpenErpHub: () => void;
  onOpenMobileSidebar: () => void;
  unsavedChanges: boolean;
  onSaveConfig: () => void;
  livePolling: boolean;
  onToggleLivePolling: () => void;
  lang: 'en' | 'bn';
  onToggleLang: () => void;
  hostname: string;
  mgmtIp: string;
  oltPortalUrl: string;
  onOpenRebootModal: () => void;
  onOpenFiberAudit: () => void;
  onOpenDriveBackup?: () => void;
  primaryCustomerUrl?: string;
  onOpenWebLinks?: () => void;
  operatorName?: string;
  onLockApp?: () => void;
  bandwidthAlertCount?: number;
  bandwidthAlertTitle?: string;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  autoSyncConfig?: AutoSyncConfig;
  onOpenSyncModal?: () => void;
  onTriggerSyncNow?: () => void;
  firebaseUserEmail?: string | null;
  onSignInFirebase?: () => void;
  onSignOutFirebase?: () => void;
  sessionRole?: 'admin' | 'staff';
  pendingFieldTaskCount?: number;
}

export const TopNav: React.FC<TopNavProps> = React.memo(({
  activeTab,
  showErpHub,
  onSelectTab,
  onOpenErpHub,
  onOpenMobileSidebar,
  unsavedChanges,
  onSaveConfig,
  livePolling,
  onToggleLivePolling,
  lang,
  onToggleLang,
  hostname,
  mgmtIp,
  oltPortalUrl,
  onOpenRebootModal,
  onOpenFiberAudit,
  onOpenDriveBackup,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  onOpenWebLinks,
  operatorName = 'adminisp',
  onLockApp,
  bandwidthAlertCount = 0,
  bandwidthAlertTitle,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  autoSyncConfig,
  onOpenSyncModal,
  onTriggerSyncNow,
  firebaseUserEmail,
  onSignInFirebase,
  onSignOutFirebase,
  sessionRole = 'admin',
  pendingFieldTaskCount = 0,
}) => {
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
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

  const currentViewLabel = showErpHub
    ? lang === 'bn'
      ? 'সিস্টেম হাব'
      : 'System Hub'
    : getErpNavLabel(activeTab, lang);

  return (
    <header className="sticky top-0 z-40 w-full bg-[#130D3A]/95 backdrop-blur-md border-b border-[#2A2066]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
        {/* Mobile Sidebar Toggle + ERP OLT SYSTEM Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open ERP OLT System menu"
            className="lg:hidden relative w-9 h-9 rounded-lg flex items-center justify-center bg-[#1D164E] border border-[#322973] text-cyan-200 hover:text-white cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
            {(bandwidthAlertCount > 0 || pendingFieldTaskCount > 0) && (
              <span
                title={bandwidthAlertTitle || undefined}
                className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-[#130D3A]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenErpHub}
            title={lang === 'bn' ? 'ERP OLT সিস্টেম হাব খুলুন' : 'Open ERP OLT System Hub'}
            className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs sm:text-[13px] font-extrabold tracking-wider text-white whitespace-nowrap">
              ERP OLT SYSTEM
            </span>
          </button>

          <span className="text-[#564D8E] text-xs select-none hidden sm:inline">/</span>

          <span className="hidden sm:inline-block text-[13px] font-semibold text-cyan-200 truncate whitespace-nowrap">
            {currentViewLabel}
          </span>
        </div>

        {/* Right Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton variant="compact" />

          {/* Open Live OLT + Customers Web Together inside App */}
          <button
            type="button"
            onClick={() => onSelectTab('live-olt')}
            title={`OLT Web (${oltPortalUrl}) + Customers Web (${primaryCustomerUrl}) একসাথে দেখুন`}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              activeTab === 'live-olt'
                ? 'bg-emerald-500/30 border-emerald-300 text-white'
                : 'text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/40'
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden xs:inline sm:inline">
              {lang === 'en' ? 'OLT + Web' : 'OLT + ওয়েব'}
            </span>
          </button>

          {/* Live Sync Status Indicator & Troubleshooting Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSyncPopoverOpen((v) => !v)}
              title="Sync Status & Connectivity Troubleshooting"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                hasSyncFailure
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 hover:bg-rose-500/30'
                  : isSyncHealthy
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-[#251E5D] border-[#3E3394] text-slate-300 hover:text-white'
              }`}
            >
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
              <span className="hidden sm:inline">
                {autoSyncing
                  ? 'Syncing...'
                  : hasSyncFailure
                  ? 'Sync Alert'
                  : isSyncHealthy
                  ? `Sync OK (${autoSyncIntervalSec}s)`
                  : 'Sync Status'}
              </span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {syncPopoverOpen && (
              <div
                onMouseLeave={() => setSyncPopoverOpen(false)}
                className="absolute right-0 mt-2 w-80 rounded-xl bg-[#1A1447] border border-[#322973] shadow-2xl p-3.5 z-50 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between border-b border-[#2B2263] pb-2">
                  <div>
                    <div className="font-semibold text-white">Sync Status &amp; Diagnostics</div>
                    <div className="text-[10.5px] font-mono text-[#9E97C8]">
                      Last Sync: {autoSyncConfig?.lastSyncedAt || 'Never'}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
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

                <div className="space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between rounded-lg bg-[#110C2E] px-2.5 py-1.5 border border-[#28205C]">
                    <span className="text-[#9E97C8]">OLT Portal</span>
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
                  {autoSyncConfig?.lastOltMessage && (
                    <div className="text-[10.5px] text-amber-200 px-1 truncate">
                      OLT: {autoSyncConfig.lastOltMessage}
                    </div>
                  )}

                  <div className="flex items-center justify-between rounded-lg bg-[#110C2E] px-2.5 py-1.5 border border-[#28205C]">
                    <span className="text-[#9E97C8]">Billing Web</span>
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
                  {autoSyncConfig?.lastBillingMessage && (
                    <div className="text-[10.5px] text-amber-200 px-1 truncate">
                      Billing: {autoSyncConfig.lastBillingMessage}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  {onTriggerSyncNow && (
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerSyncNow();
                        setSyncPopoverOpen(false);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${autoSyncing ? 'animate-spin' : ''}`} />
                      <span>Retry Sync</span>
                    </button>
                  )}
                  {onOpenSyncModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setSyncPopoverOpen(false);
                        onOpenSyncModal();
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] font-semibold cursor-pointer"
                    >
                      Troubleshoot
                    </button>
                  )}
                </div>

                {(onSignInFirebase || onSignOutFirebase) && (
                  <div className="pt-2 border-t border-[#2B2263] flex items-center justify-between gap-2 text-[10.5px]">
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
                        <span className="text-[#9E97C8]">Firestore Cloud Sync</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSyncPopoverOpen(false);
                            onSignInFirebase?.();
                          }}
                          className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                        >
                          Connect Cloud
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quick Fiber Audit shortcut */}
          <button
            type="button"
            onClick={onOpenFiberAudit}
            className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-indigo-100 bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Open ONU MAC Path, Power & Loss Auditor"
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>{lang === 'en' ? 'MAC Audit' : 'ফাইবার অডিট'}</span>
          </button>

          {/* Quick Google Drive Backup shortcut */}
          {onOpenDriveBackup && (
            <button
              type="button"
              onClick={onOpenDriveBackup}
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-100 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Open Google Drive Cloud Backup System"
            >
              <Cloud className="w-3.5 h-3.5 text-sky-300" />
              <span>{lang === 'en' ? 'Drive Backup' : 'ড্রাইভ ব্যাকআপ'}</span>
            </button>
          )}

          {/* Customers Web Portal Direct Link */}
          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open Customers Web (${primaryCustomerUrl})`}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-violet-100 bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 text-violet-300" />
            <span>{lang === 'en' ? 'Customers Web' : 'কাস্টমার ওয়েব'}</span>
          </a>

          {/* App & Customer Web Links Manager */}
          {onOpenWebLinks && (
            <button
              type="button"
              onClick={onOpenWebLinks}
              title={lang === 'en' ? 'App Link & Customer Web Links' : 'অ্যাপ লিংক ও কাস্টমার লিংক'}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#221A57] border border-[#342A78] text-cyan-300 hover:text-white hover:bg-[#2B226C] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              <Link2 className="w-4 h-4" />
            </button>
          )}

          {/* Save Config to Flash */}
          <button
            type="button"
            onClick={handleSave}
            title={unsavedChanges ? 'Save running configuration to flash' : 'Configuration saved'}
            className={`relative w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
              unsavedChanges
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300 hover:bg-amber-500/30'
                : justSaved
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-[#221A57] border-[#342A78] text-[#C4BEE8] hover:text-white hover:bg-[#2B226C]'
            }`}
          >
            {justSaved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {unsavedChanges && !justSaved && (
              <span className="sr-only">Unsaved configuration changes</span>
            )}
          </button>

          {/* Live Polling / Language Toggle */}
          <button
            type="button"
            onClick={onToggleLivePolling}
            title={livePolling ? 'Live Telemetry Active (Click to pause)' : 'Live Telemetry Paused (Click to resume)'}
            className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
              livePolling
                ? 'bg-[#221A57] border-[#342A78] text-cyan-300 hover:bg-[#2B226C]'
                : 'bg-[#1A1444] border-[#2C2364] text-[#7D75A8] hover:text-white'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${livePolling ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            title={lang === 'en' ? 'বাংলায় দেখুন' : 'Switch to English'}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-[#221A57] border border-[#342A78] text-[#C4BEE8] hover:text-white hover:bg-[#2B226C] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            <Globe className="w-4 h-4" />
          </button>

          {onLockApp && (
            <button
              type="button"
              onClick={onLockApp}
              title={lang === 'en' ? 'Lock App (OLT Password Screen)' : 'লক / লগআউট করুন'}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#221A57] border border-[#342A78] text-amber-300 hover:text-white hover:bg-[#2B226C] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}

          {/* Operator Profile */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full hover:bg-white/[0.06] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-300 to-violet-500 flex items-center justify-center text-[#130D3A]">
                <User className="w-4 h-4" />
              </div>
              <span className="hidden sm:inline text-[13px] font-medium text-slate-200 whitespace-nowrap shrink-0">
                {operatorName}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {userMenuOpen && (
              <div
                onMouseLeave={() => setUserMenuOpen(false)}
                className="absolute right-0 mt-2 w-60 rounded-xl bg-[#1A1447] border border-[#322973] shadow-2xl p-2 z-50"
              >
                <div className="px-3 py-2 border-b border-[#2B2263] mb-1">
                  <div className="text-xs font-semibold text-white">{hostname}</div>
                  <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                    IP: {mgmtIp} · Role: {sessionRole === 'staff' ? 'Field Staff' : 'SuperAdmin'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onToggleLang();
                    setUserMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.06] rounded-lg cursor-pointer"
                >
                  <span>Language / ভাষা</span>
                  <span className="font-mono text-cyan-300">{lang === 'en' ? 'EN → BN' : 'BN → EN'}</span>
                </button>
                <a
                  href={oltPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setUserMenuOpen(false)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs text-emerald-300 hover:bg-white/[0.06] rounded-lg"
                >
                  <span className="flex items-center gap-2">
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open OLT Web Login</span>
                  </span>
                </a>
                <a
                  href={primaryCustomerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setUserMenuOpen(false)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs text-cyan-300 hover:bg-white/[0.06] rounded-lg"
                >
                  <span className="flex items-center gap-2">
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Customers Web (admin.bhola.net)</span>
                  </span>
                </a>
                <a
                  href="https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=320224#"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setUserMenuOpen(false)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs text-violet-300 hover:bg-white/[0.06] rounded-lg"
                >
                  <span className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5" />
                    <span>Customer Details (CID 320224)</span>
                  </span>
                </a>
                {onOpenWebLinks && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onOpenWebLinks();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.06] rounded-lg cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>App Link & Customer Links</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab('maintenance');
                    setUserMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.06] rounded-lg cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5 text-violet-400" />
                  <span>System & Firmware Info</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenRebootModal();
                    setUserMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/10 rounded-lg cursor-pointer mt-0.5"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Reboot OLT Chassis</span>
                </button>
                {onLockApp && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLockApp();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-amber-300 hover:bg-amber-500/10 rounded-lg cursor-pointer mt-0.5 border-t border-[#2B2263] pt-2.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{lang === 'en' ? 'Lock & Logout OLT' : 'লক ও লগআউট'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
});
