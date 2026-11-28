import React from 'react';
import { Activity, Cable, ExternalLink, GitBranch, Globe, Network, RefreshCw, ShieldCheck } from 'lucide-react';
import { NavTab } from '../types/olt';
import { ERP_NAV_ITEMS } from '../utils/navItems';

interface ErpOrbitalHubProps {
  mode: 'login' | 'launcher';
  lang: 'en' | 'bn';
  selectedTab?: NavTab | null;
  onSelectSystem: (tab: NavTab) => void;
  oltPortalUrl: string;
  primaryCustomerUrl?: string;
  bandwidthAlertCount?: number;
  pendingFieldTaskCount?: number;
  onOpenFiberAudit?: () => void;
  onOpenTopologyMap?: () => void;
  onOpenCableRoutes?: () => void;
  onOpenSplitters?: () => void;
  onOpenSyncModal?: () => void;
  compact?: boolean;
}

export const ErpOrbitalHub: React.FC<ErpOrbitalHubProps> = ({
  mode,
  lang,
  selectedTab = null,
  onSelectSystem,
  oltPortalUrl,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  bandwidthAlertCount = 0,
  pendingFieldTaskCount = 0,
  onOpenFiberAudit,
  onOpenTopologyMap,
  onOpenCableRoutes,
  onOpenSplitters,
  onOpenSyncModal,
  compact = false,
}) => {
  // 12 primary OLT modules arranged around the orbital ring (live-olt is in the portal card below & sidebar)
  const ringItems = ERP_NAV_ITEMS.filter((item) => item.id !== 'live-olt');
  const radiusPct = 38.5;

  return (
    <div className="rounded-2xl bg-[#050D24]/95 border border-cyan-500/25 shadow-2xl p-4 sm:p-6 space-y-5 relative overflow-hidden">
      {/* Subtle radial dot matrix & cyan ambient aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage: 'radial-gradient(rgba(56, 189, 248, 0.35) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(6,182,212,0.16),transparent_62%)]"
      />

      {/* Top Hub Identity Strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/25 to-blue-600/30 border border-cyan-400/50 flex items-center justify-center shrink-0">
            <svg width="24" height="18" viewBox="0 0 36 26" fill="none" aria-hidden="true">
              <path
                d="M14 2L3 13L14 24L18.5 19.5L12 13L18.5 6.5L14 2Z"
                fill="url(#hub_cdata_orange)"
              />
              <path
                d="M21 5L14 12L21 19L24.5 15.5L21 12L24.5 8.5L21 5Z"
                fill="#38BDF8"
              />
              <defs>
                <linearGradient id="hub_cdata_orange" x1="3" y1="2" x2="18.5" y2="24" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FB923C" />
                  <stop offset="1" stopColor="#EA580C" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-wide text-white truncate">
              DIP BHOLA NETWORK · ERP OLT SYSTEM
            </h2>
            <p className="text-[11.5px] text-cyan-200/80 truncate">
              {mode === 'login'
                ? lang === 'bn'
                  ? 'যেকোনো সিস্টেম সিলেক্ট করে লগইন করুন — সরাসরি সেই সিস্টেমে প্রবেশ করবে'
                  : 'Select any OLT module before login or sign in to open the ERP hub'
                : lang === 'bn'
                ? 'যেকোনো সিস্টেমে চাপ দিন — শুধু তার ড্যাশবোর্ড ও নিয়ন্ত্রণ চালু হবে'
                : 'Select any module below to launch its OLT workspace'}
            </p>
          </div>
        </div>

        <div className="text-[11px] font-mono text-cyan-300 flex items-center gap-2 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>{selectedTab ? `Target: ${selectedTab}` : `${ringItems.length} OLT Modules`}</span>
        </div>
      </div>

      {/* Desktop & Tablet Orbital Ring (Zero-Overlap Outer Label Placement) */}
      <div
        className={`relative z-10 hidden sm:block mx-auto ${
          compact ? 'max-w-[540px] h-[440px]' : 'max-w-[660px] h-[510px]'
        }`}
      >
        {/* Concentric Glowing Rings */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[77%] h-[77%] rounded-full border border-cyan-400/20"
        />
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[56%] h-[56%] rounded-full border border-dashed border-cyan-300/35 animate-spin"
          style={{ animationDuration: '55s' }}
        />
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[43%] h-[43%] rounded-full border-2 border-dotted border-cyan-400/45"
        />

        {/* Center ERP OLT SYSTEM Core */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-gradient-to-b from-[#0C214A] to-[#06112B] border-2 border-cyan-400/75 shadow-[0_0_45px_rgba(34,211,238,0.28)] flex flex-col items-center justify-center text-center p-3">
          <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
            CDATA · BHOLA
          </span>
          <span className="text-2xl font-extrabold italic tracking-tight text-white leading-tight mt-0.5">
            ERP
          </span>
          <span className="text-[11px] font-bold tracking-[0.14em] text-cyan-300 uppercase">
            OLT SYSTEM
          </span>
          <span className="text-[10px] text-slate-300 mt-1">
            {mode === 'login'
              ? lang === 'bn'
                ? 'লগইন শুরু'
                : 'Login Ready'
              : lang === 'bn'
              ? 'সিস্টেম হাব'
              : 'System Hub'}
          </span>
        </div>

        {/* 12 Orbital System Nodes */}
        {ringItems.map((item, idx) => {
          const Icon = item.icon;
          const angleDeg = -90 + (idx * 360) / ringItems.length;
          const angleRad = (angleDeg * Math.PI) / 180;
          const cos = Math.cos(angleRad);
          const sin = Math.sin(angleRad);
          const leftPct = 50 + radiusPct * cos;
          const topPct = 50 + radiusPct * sin;

          const isSelected = selectedTab === item.id;
          const hasBwAlert = item.id === 'bandwidth' && bandwidthAlertCount > 0;
          const hasJobs = item.id === 'field-staff' && pendingFieldTaskCount > 0;
          const label = lang === 'bn' ? item.shortBn : item.shortEn;

          // Smart outer label anchor so text extends outward from ring center with zero collision
          let labelPositionClass = 'top-full mt-1.5 left-1/2 -translate-x-1/2 text-center';
          if (sin < -0.75) {
            labelPositionClass = 'bottom-full mb-1.5 left-1/2 -translate-x-1/2 text-center';
          } else if (sin > 0.75) {
            labelPositionClass = 'top-full mt-1.5 left-1/2 -translate-x-1/2 text-center';
          } else if (cos >= 0.3) {
            labelPositionClass = 'left-full ml-2 top-1/2 -translate-y-1/2 text-left';
          } else if (cos <= -0.3) {
            labelPositionClass = 'right-full mr-2 top-1/2 -translate-y-1/2 text-right';
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSystem(item.id)}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="group absolute -translate-x-1/2 -translate-y-1/2 focus:outline-none cursor-pointer"
            >
              <div
                className={`relative w-12 h-12 rounded-full flex items-center justify-center border transition-all duration-150 ${
                  isSelected
                    ? 'bg-cyan-500 text-[#041026] border-cyan-200 shadow-[0_0_22px_rgba(34,211,238,0.65)] scale-110'
                    : hasBwAlert
                    ? 'bg-[#1F1233] text-rose-300 border-rose-400/70 group-hover:scale-110 group-hover:border-rose-300'
                    : 'bg-[#0B1B3E] text-cyan-200 border-cyan-400/45 shadow-[0_0_16px_rgba(6,182,212,0.18)] group-hover:scale-110 group-hover:border-cyan-300 group-hover:bg-[#10295C] group-hover:text-white'
                }`}
              >
                <Icon className="w-5 h-5" />
                {hasBwAlert && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {bandwidthAlertCount}
                  </span>
                )}
                {hasJobs && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {pendingFieldTaskCount}
                  </span>
                )}
              </div>

              <span
                className={`absolute whitespace-nowrap px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${labelPositionClass} ${
                  isSelected
                    ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                    : 'bg-[#07142E]/95 border-cyan-500/30 text-slate-100 group-hover:border-cyan-300/70 group-hover:text-white'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mobile Compact Orbital Center + Clean Non-Overlapping Grid (< 640px) */}
      <div className="relative z-10 sm:hidden space-y-4">
        <div className="mx-auto w-32 h-32 rounded-full bg-gradient-to-b from-[#0C214A] to-[#06112B] border-2 border-cyan-400/75 shadow-[0_0_32px_rgba(34,211,238,0.28)] flex flex-col items-center justify-center text-center p-2">
          <span className="text-[9px] font-mono uppercase tracking-[0.18em] text-cyan-300">
            CDATA
          </span>
          <span className="text-xl font-extrabold italic text-white leading-tight">ERP</span>
          <span className="text-[10px] font-bold tracking-[0.12em] text-cyan-300 uppercase">
            OLT SYSTEM
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {ringItems.map((item) => {
            const Icon = item.icon;
            const isSelected = selectedTab === item.id;
            const hasBwAlert = item.id === 'bandwidth' && bandwidthAlertCount > 0;
            const label = lang === 'bn' ? item.shortBn : item.shortEn;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSystem(item.id)}
                className={`relative rounded-xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1.5 text-center transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-cyan-500/20 border-cyan-300 text-white'
                    : hasBwAlert
                    ? 'bg-rose-500/10 border-rose-400/50 text-rose-200'
                    : 'bg-[#091838]/90 border-cyan-500/30 text-slate-100 hover:border-cyan-300'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center border ${
                    isSelected
                      ? 'bg-cyan-500 text-[#041026] border-cyan-200'
                      : 'bg-[#0E224F] text-cyan-300 border-cyan-400/40'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-medium leading-tight truncate max-w-full">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Connected Web Portals & Quick Entry Bar (Matches Screenshot 2 Bottom Strip) */}
      <div className="relative z-10 rounded-xl bg-[#071430]/95 border border-cyan-500/25 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">
                {lang === 'bn' ? 'সংযুক্ত OLT ও কাস্টমার ওয়েব পোর্টাল' : 'Connected OLT & Billing Portals'}
              </div>
              <div className="text-[11px] font-mono text-cyan-300/85 truncate">
                {oltPortalUrl} · {primaryCustomerUrl}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectSystem('live-olt')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#041026] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'পোর্টাল খুলুন (OLT + Web)' : 'Open OLT + Web'}</span>
          </button>

          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-cyan-400/35 text-cyan-100 text-xs font-medium whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-cyan-300" />
            <span>{lang === 'bn' ? 'নতুন ট্যাব' : 'New Tab'}</span>
          </a>

          {onOpenTopologyMap && (
            <button
              type="button"
              onClick={onOpenTopologyMap}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-cyan-400/45 text-cyan-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Network className="w-3.5 h-3.5 text-cyan-300" />
              <span>{lang === 'bn' ? 'টপোলজি ম্যাপ' : 'Topology Map'}</span>
            </button>
          )}

          {onOpenCableRoutes && (
            <button
              type="button"
              onClick={onOpenCableRoutes}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-emerald-400/45 text-emerald-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Cable className="w-3.5 h-3.5 text-emerald-400" />
              <span>{lang === 'bn' ? 'অফিস অপটিক্যাল ক্যাবল' : 'Optical Cable Info'}</span>
            </button>
          )}

          {onOpenSplitters && (
            <button
              type="button"
              onClick={onOpenSplitters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-cyan-400/45 text-cyan-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5 text-cyan-300" />
              <span>{lang === 'bn' ? 'স্প্লিটার তথ্য (ছবির মতন)' : 'Splitter Info'}</span>
            </button>
          )}

          {onOpenFiberAudit && (
            <button
              type="button"
              onClick={onOpenFiberAudit}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-cyan-400/35 text-emerald-200 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>{lang === 'bn' ? 'ফাইবার অডিট' : 'MAC Audit'}</span>
            </button>
          )}

          {onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E214A] hover:bg-[#142D61] border border-cyan-400/35 text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-cyan-300" />
              <span>{lang === 'bn' ? 'বদলান / সিঙ্ক' : 'Sync Setup'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
