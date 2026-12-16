import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Pencil,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  Store,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { TeamMemberProfile } from '../types/olt';
import {
  PUBLISHED_APP_ORIGIN,
  PUBLISHED_PLAY_STORE_LINK,
} from '../utils/appStoreLinks';
import { usePWAInstall } from '../utils/usePWAInstall';

interface TwaConfigState {
  packageName: string;
  sha256Fingerprints: string[];
  playStoreUrl: string;
  updatedAt?: string;
}

interface PlayStoreAppModalProps {
  mode: 'landing' | 'modal';
  onEnterApp: () => void;
  onClose?: () => void;
  isAdmin?: boolean;
  companyName?: string;
  teamProfiles?: TeamMemberProfile[];
  teamInviteCode?: string;
}

type ShareAudience = 'all' | 'staff' | 'share_partner';

const LOCAL_PLAY_URL_KEY = 'olt_play_store_url_v1';

const APP_CAPABILITIES = [
  {
    title: 'Live OLT Telemetry & Fiber Audit',
    desc: 'Monitor PON Tx/Rx power, LOS alerts, optical fiber length, and installation snapshot comparisons.',
  },
  {
    title: 'Office Optical Cable & Splitter Maps',
    desc: 'Track 12F/24F office trunk cables, TIA-598 core colors, splitter ratio power budgets, and free cores.',
  },
  {
    title: 'Customer Billing & Field Staff Sync',
    desc: 'Match MAC/SN records automatically, push field repair dispatches, and work offline with local sync.',
  },
];

function buildPackagePlayStoreUrl(pkg: string): string {
  const cleanPkg = (pkg || 'com.dipbhola.oltsync').trim() || 'com.dipbhola.oltsync';
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(cleanPkg)}`;
}

function readLocalPlayStoreUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(LOCAL_PLAY_URL_KEY) || '').trim();
  } catch {
    return '';
  }
}

function writeLocalPlayStoreUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (url.trim()) {
      window.localStorage.setItem(LOCAL_PLAY_URL_KEY, url.trim());
    } else {
      window.localStorage.removeItem(LOCAL_PLAY_URL_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function formatWhatsappDigits(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  return digits;
}

const GooglePlayTriangleIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path fill="#4285F4" d="M3.6 2.3C3.2 2.7 3 3.3 3 4.1v15.8c0 .8.2 1.4.6 1.8l.1.1 8.8-8.8v-.2L3.7 2.2l-.1.1z" />
    <path fill="#34A853" d="M15.4 15.8l-2.9-2.9v-.2l2.9-2.9.1.1 3.5 2c1 .6 1 1.5 0 2.1l-3.5 2-.1-.2z" />
    <path fill="#FBBC05" d="M15.5 15.7l-3-3-8.9 8.9c.3.3.9.4 1.6 0l10.3-5.9z" />
    <path fill="#EA4335" d="M15.5 8.3L5.2 2.4c-.7-.4-1.3-.3-1.6 0l8.9 8.9 3-3z" />
  </svg>
);

export const PlayStoreAppModal: React.FC<PlayStoreAppModalProps> = ({
  mode,
  onEnterApp,
  onClose,
  isAdmin = true,
  companyName = 'Dip Bhola Network',
  teamProfiles = [],
  teamInviteCode = 'DIP-4829',
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInIframe,
    isDevPreviewHost,
    swStatus,
    manifestStatus,
    publicManifestReachable,
    install,
    openHelperModal,
  } = usePWAInstall();

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [showTwaSettings, setShowTwaSettings] = useState(false);
  const [editingPlayUrl, setEditingPlayUrl] = useState(false);
  const [shareAudience, setShareAudience] = useState<ShareAudience>('all');

  const initialLocalPlayUrl = readLocalPlayStoreUrl();
  const [twaConfig, setTwaConfig] = useState<TwaConfigState>({
    packageName: 'com.dipbhola.oltsync',
    sha256Fingerprints: [],
    playStoreUrl: initialLocalPlayUrl,
  });
  const [draftPackage, setDraftPackage] = useState('com.dipbhola.oltsync');
  const [draftSha, setDraftSha] = useState('');
  const [draftPlayUrl, setDraftPlayUrl] = useState(initialLocalPlayUrl);
  const [savingTwa, setSavingTwa] = useState(false);
  const [twaFeedback, setTwaFeedback] = useState<string | null>(null);
  const [playEditFeedback, setPlayEditFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/pwa/twa-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok || !data.config) return;
        const cfg = data.config as TwaConfigState;
        const resolvedPlayUrl = (cfg.playStoreUrl || '').trim();
        const mergedCfg: TwaConfigState = {
          ...cfg,
          playStoreUrl: resolvedPlayUrl,
        };
        setTwaConfig(mergedCfg);
        setDraftPackage(cfg.packageName || 'com.dipbhola.oltsync');
        setDraftSha((cfg.sha256Fingerprints || []).join(', '));
        setDraftPlayUrl(resolvedPlayUrl);
        writeLocalPlayStoreUrl(resolvedPlayUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Only treat Google Play Store URL as live when Admin explicitly saved a published Play Store link.
  // Never force an unpublished play.google.com URL as the default share/open link (which traps Android into the Play Store app with "Item not found").
  const savedPlayStoreUrl = twaConfig.playStoreUrl.trim();
  const primaryWorkingAppLink = PUBLISHED_PLAY_STORE_LINK;
  const appTitle = `${companyName} — C-Data App`;
  const staffJoinUrl = `${PUBLISHED_APP_ORIGIN}/?join=${encodeURIComponent(teamInviteCode || 'DIP-4829')}`;

  const shareableMembers = useMemo(() => {
    const activeMembers = teamProfiles.filter((m) => m.active !== false);
    if (shareAudience === 'staff') {
      return activeMembers.filter((m) => m.role === 'staff');
    }
    if (shareAudience === 'share_partner') {
      return activeMembers.filter((m) => m.role === 'share_partner');
    }
    return activeMembers.filter((m) => m.role !== 'admin');
  }, [teamProfiles, shareAudience]);

  const flashToast = (msg: string) => {
    setShareToast(msg);
    setTimeout(() => setShareToast((curr) => (curr === msg ? null : curr)), 2400);
  };

  const copyValue = async (key: string, val: string, toastMessage?: string) => {
    try {
      await navigator.clipboard?.writeText(val);
      setCopiedKey(key);
      if (toastMessage) flashToast(toastMessage);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNativeShare = async (
    key: string,
    urlToShare: string,
    shareText: string,
    toastMessage: string
  ) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: appTitle,
          text: shareText,
          url: urlToShare,
        });
        flashToast('Shared successfully!');
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    void copyValue(key, shareText || urlToShare, toastMessage);
  };

  const persistTwaConfig = async (
    nextPackage: string,
    nextFingerprints: string[],
    nextPlayUrl: string
  ): Promise<{ ok: boolean; error?: string; config?: TwaConfigState }> => {
    const res = await fetch('/api/pwa/twa-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packageName: nextPackage,
        sha256Fingerprints: nextFingerprints,
        playStoreUrl: nextPlayUrl,
      }),
    });
    const json = await res.json();
    return json as { ok: boolean; error?: string; config?: TwaConfigState };
  };

  const saveQuickPlayUrlValue = async (nextUrl: string) => {
    if (!isAdmin) return;
    const cleanedUrl = nextUrl.trim();
    if (
      cleanedUrl &&
      !/^https:\/\/play\.google\.com\/store\/apps\/details\?/i.test(cleanedUrl)
    ) {
      setPlayEditFeedback({
        type: 'err',
        text: 'সঠিক Google Play Store লিংক দিন (https://play.google.com/store/apps/details?id=...)',
      });
      return;
    }

    setSavingTwa(true);
    setPlayEditFeedback(null);
    try {
      const json = await persistTwaConfig(
        twaConfig.packageName || 'com.dipbhola.oltsync',
        twaConfig.sha256Fingerprints || [],
        cleanedUrl
      );
      if (!json.ok || !json.config) {
        setPlayEditFeedback({
          type: 'err',
          text: json.error || 'Google Play Store লিংক সেভ করা যায়নি।',
        });
      } else {
        setTwaConfig(json.config);
        setDraftPlayUrl(json.config.playStoreUrl || '');
        writeLocalPlayStoreUrl(json.config.playStoreUrl || '');
        setEditingPlayUrl(false);
        flashToast(
          cleanedUrl
            ? 'Google Play Store link saved!'
            : 'Cleared Play Store URL — using direct App Link!'
        );
      }
    } catch {
      const nextCfg: TwaConfigState = {
        ...twaConfig,
        playStoreUrl: cleanedUrl,
        updatedAt: new Date().toISOString(),
      };
      setTwaConfig(nextCfg);
      setDraftPlayUrl(cleanedUrl);
      writeLocalPlayStoreUrl(cleanedUrl);
      setEditingPlayUrl(false);
      flashToast(cleanedUrl ? 'Saved locally!' : 'Cleared Play Store URL!');
    } finally {
      setSavingTwa(false);
    }
  };

  const handleSaveQuickPlayUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveQuickPlayUrlValue(draftPlayUrl);
  };

  const handleSaveTwaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingTwa(true);
    setTwaFeedback(null);
    try {
      const fingerprints = draftSha
        .split(/[\s,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const json = await persistTwaConfig(
        draftPackage.trim(),
        fingerprints,
        draftPlayUrl.trim()
      );
      if (!json.ok || !json.config) {
        setTwaFeedback(json.error || 'Unable to save TWA configuration.');
      } else {
        setTwaConfig(json.config);
        setDraftPlayUrl(json.config.playStoreUrl || '');
        writeLocalPlayStoreUrl(json.config.playStoreUrl || '');
        setTwaFeedback('Saved! /.well-known/assetlinks.json is now live for Google Play TWA.');
      }
    } catch {
      setTwaFeedback('Network error saving configuration.');
    } finally {
      setSavingTwa(false);
    }
  };

  const buildAudienceInviteMessage = (
    audience: ShareAudience,
    member?: TeamMemberProfile
  ): string => {
    const recipientTitle = member
      ? `${member.fullName} (${member.role === 'share_partner' ? 'শেয়ার অংশীদার' : 'স্টাফ'})`
      : audience === 'staff'
      ? 'ফিল্ড স্টাফ / টেকনিশিয়ান'
      : audience === 'share_partner'
      ? 'শেয়ার অংশীদার'
      : 'স্টাফ ও শেয়ার অংশীদার';

    const lines = [
      `${appTitle}`,
      `প্রিয় ${recipientTitle}, সরাসরি অ্যাপ ওপেন ও ইনস্টল করার লিংক:`,
      '',
      `App Open & Install Link (Chrome / Mobile):`,
      primaryWorkingAppLink,
    ];

    if (savedPlayStoreUrl) {
      lines.push('', `Google Play Store Link:`, savedPlayStoreUrl);
    }

    if (audience === 'staff' || member?.role === 'staff') {
      lines.push('', `ফিল্ড টিম জয়েন লিংক (Code: ${teamInviteCode}):`, staffJoinUrl);
    } else if (audience === 'share_partner' || member?.role === 'share_partner') {
      lines.push('', `পোর্টাল ড্যাশবোর্ড লিংক:`, PUBLISHED_APP_ORIGIN);
    }

    if (member?.username) {
      lines.push('', `আপনার প্রোফাইল ইউজারনেম: @${member.username}`);
    }
    return lines.join('\n');
  };

  const isDevOrBlocked = isInIframe || isDevPreviewHost || publicManifestReachable === false;

  const audienceMessage = buildAudienceInviteMessage(shareAudience);
  const whatsappDirectShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `${appTitle} — সরাসরি অ্যাপ ইনস্টল ও ওপেন লিংক:\n${primaryWorkingAppLink}`
  )}`;
  const whatsappAudienceShareUrl = `https://wa.me/?text=${encodeURIComponent(audienceMessage)}`;
  const whatsappSavedPlayShareUrl = savedPlayStoreUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `${appTitle}\nGoogle Play Store লিংক:\n${savedPlayStoreUrl}`
      )}`
    : '';

  const cardContent = (
    <div className="w-full max-w-3xl rounded-2xl bg-[#0D1426] border border-slate-800 shadow-2xl overflow-hidden text-slate-100">
      {/* Top Store Navigation Bar */}
      <div className="px-5 py-3.5 bg-[#080D1A] border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-sm">
            <GooglePlayTriangleIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              প্লে স্টোর অ্যাপ সেন্টার · App Install &amp; Share Hub
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              অ্যাপ ইনস্টল, সরাসরি ওপেন ও স্টাফ/শেয়ার অংশীদার লিংক শেয়ার
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {shareToast && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-medium text-emerald-300 whitespace-nowrap">
              <Check className="w-3 h-3" />
              {shareToast}
            </span>
          )}
          {mode === 'landing' ? (
            <button
              type="button"
              onClick={onEnterApp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Open Web Console</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Store Listing"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Play Store Hero Block */}
      <div className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-5">
          <img
            src="/icon-512.png"
            alt="Dip Bhola Network C-Data App Icon"
            referrerPolicy="no-referrer"
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border border-slate-700/80 shadow-lg bg-[#040E22] shrink-0 object-cover"
          />

          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight leading-tight">
                {appTitle}
              </h1>
              <div className="text-xs font-medium text-emerald-400 mt-1">
                {companyName} · Official C-Data OLT &amp; Billing App
              </div>
            </div>

            {/* 3-Column Technical Specs */}
            <div className="grid grid-cols-3 divide-x divide-slate-800 rounded-xl bg-[#0A101F] border border-slate-800 py-2.5 text-center">
              <div className="px-2">
                <div className="text-xs font-semibold text-white">Android · iOS</div>
                <div className="text-[10.5px] text-slate-400 mt-0.5">Browser &amp; WebAPK</div>
              </div>
              <div className="px-2">
                <div className="text-xs font-semibold text-white font-mono tabular-nums">
                  {manifestStatus === 'valid' && swStatus === 'active' ? 'Verified' : 'WebAPK'}
                </div>
                <div className="text-[10.5px] text-slate-400 mt-0.5">Offline Ready</div>
              </div>
              <div className="px-2">
                <div className="text-xs font-semibold text-emerald-400 font-mono tabular-nums">
                  HTTPS
                </div>
                <div className="text-[10.5px] text-slate-400 mt-0.5">Auto-Updating</div>
              </div>
            </div>
          </div>
        </div>

        {/* Context Warning if opened inside Preview Iframe or Dev Proxy */}
        {!isInstalled && isDevOrBlocked && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold text-amber-200">
                সরাসরি Android Chrome-এ Published App Link খুলুন
              </div>
              <p className="text-[11.5px] text-amber-200/85 leading-relaxed">
                {isInIframe
                  ? 'এখন অ্যাপটি প্রিভিউ ফ্রেমের ভেতরে খোলা আছে। Chrome-এ Play Store-এর মতো 1-Tap Install পেতে নিচের "Open App Store Link" বাটনে চাপ দিয়ে সরাসরি ব্রাউজারে খুলুন।'
                  : 'অস্থায়ী Dev Preview (ais-dev) ডোমেইনে Chrome WebAPK ইনস্টল ব্লক করে। স্থায়ী Play Store-স্টাইল অ্যাপ ইনস্টলের জন্য নিচের Published App Link সরাসরি Chrome-এ ওপেন করুন।'}
              </p>
            </div>
          </div>
        )}

        {/* Primary Emerald Install CTA + Secondary Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isInstalled ? (
            <button
              type="button"
              onClick={onEnterApp}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Open Installed App</span>
            </button>
          ) : isDevOrBlocked ? (
            <a
              href={primaryWorkingAppLink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[220px] inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open App Store Link in Chrome</span>
            </a>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => openHelperModal('ios-manual')}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <Smartphone className="w-4 h-4" />
              <span>Install on iPhone / iPad (Safari Share → Add)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void install()}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{isInstallable ? 'Install App' : 'Install / Add to Home Screen'}</span>
            </button>
          )}

          {savedPlayStoreUrl && (
            <a
              href={savedPlayStoreUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0A101F] hover:bg-slate-800 border border-emerald-500/45 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Store className="w-4 h-4 text-emerald-400" />
              <span>Open Google Play</span>
            </a>
          )}

          <button
            type="button"
            onClick={onEnterApp}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0A101F] hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4 text-cyan-400" />
            <span>Open Dashboard</span>
          </button>
        </div>

        {/* PRIMARY WORKING APP LINK: Direct App Store & WebAPK Link (Always works in Chrome / Mobile — never traps into broken Play Store app) */}
        <div className="rounded-xl bg-[#0A101F] border border-emerald-500/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <Link2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  সরাসরি অ্যাপ ওপেন ও ইনস্টল লিংক (Live App Store Link)
                </div>
                <div className="text-[11px] text-slate-400">
                  এই লিংকে চাপ দিলে Google Play Store অ্যাপে না গিয়ে সরাসরি আপনার ব্রাউজার/মোবাইলে অ্যাপ খুলবে ও ইনস্টল হবে
                </div>
              </div>
            </div>

            <span className="text-[11px] font-mono text-emerald-300 whitespace-nowrap">
              Active Now
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[210px] rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2 font-mono text-xs text-emerald-300 truncate select-all">
              {primaryWorkingAppLink}
            </div>

            <a
              href={primaryWorkingAppLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#11192E] hover:bg-slate-800 border border-emerald-500/45 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Link</span>
            </a>

            <button
              type="button"
              onClick={() =>
                void handleNativeShare(
                  'store-link',
                  primaryWorkingAppLink,
                  `${appTitle} — সরাসরি অ্যাপ ইনস্টল ও ওপেন লিংক:\n${primaryWorkingAppLink}`,
                  'Live App link copied!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <a
              href={whatsappDirectShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() =>
                void copyValue('store-link', primaryWorkingAppLink, 'App link copied!')
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedKey === 'store-link' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Dedicated Staff & Share Partner Link Share Center */}
        <div className="rounded-xl bg-[#0A101F] border border-cyan-500/35 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center shrink-0">
                <Users className="w-3.5 h-3.5 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  স্টাফ ও শেয়ার অংশীদার লিংক শেয়ার (Staff &amp; Share Partner Invite)
                </div>
                <div className="text-[11px] text-slate-400">
                  অ্যাপ ওপেন লিংক{savedPlayStoreUrl ? ', Play Store লিংক' : ''} ও টিম অ্যাক্সেস একসাথে পাঠান
                </div>
              </div>
            </div>

            {/* Segmented Audience Filter Tabs */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#080D1A] border border-slate-800">
              {(
                [
                  { id: 'all', label: 'সবাই (All)' },
                  { id: 'staff', label: 'স্টাফ (Staff)' },
                  { id: 'share_partner', label: 'শেয়ার অংশীদার' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setShareAudience(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    shareAudience === tab.id
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Action Buttons for Selected Audience */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void handleNativeShare(
                  'audience-invite',
                  primaryWorkingAppLink,
                  audienceMessage,
                  'Team app invite copied!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Team Invite</span>
            </button>

            <a
              href={whatsappAudienceShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>WhatsApp Group / Broadcast</span>
            </a>

            <button
              type="button"
              onClick={() =>
                void copyValue(
                  'audience-invite',
                  audienceMessage,
                  'Team app invite copied!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {copiedKey === 'audience-invite' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Copy Full Message</span>
                </>
              )}
            </button>
          </div>

          {/* Saved Staff & Share Partners Directory Quick-Share */}
          {shareableMembers.length > 0 && (
            <div className="rounded-lg bg-[#080D1A] border border-slate-800 divide-y divide-slate-800/80">
              {shareableMembers.map((member) => {
                const msg = buildAudienceInviteMessage(
                  member.role === 'share_partner' ? 'share_partner' : 'staff',
                  member
                );
                const digits = formatWhatsappDigits(member.phone);
                const memberWaUrl = digits
                  ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
                  : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                const copyId = `member-${member.id}`;

                return (
                  <div
                    key={member.id}
                    className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-[#0D1426] border border-slate-700 flex items-center justify-center shrink-0">
                        <UserCheck className="w-3.5 h-3.5 text-cyan-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {member.fullName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {member.role === 'share_partner' ? 'শেয়ার অংশীদার' : 'স্টাফ'} · @{member.username}
                          {member.phone ? ` · ${member.phone}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={memberWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-300 text-[11px] font-semibold whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        <span>WhatsApp পাঠান</span>
                      </a>

                      <button
                        type="button"
                        onClick={() =>
                          void copyValue(
                            copyId,
                            msg,
                            `${member.fullName}-এর জন্য অ্যাপ লিংক কপি হয়েছে!`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {copiedKey === copyId ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Official Google Play Console Store Link (Only active when Admin saves a published Play Store URL) */}
        <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0">
                <GooglePlayTriangleIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  Google Play Store Link (Play Console-এ পাবলিশ করা হলে)
                </div>
                <div className="text-[11px] text-slate-400">
                  {savedPlayStoreUrl
                    ? 'অফিশিয়াল Play Store লিংক যুক্ত আছে — নিচ থেকে ওপেন বা শেয়ার করতে পারেন'
                    : 'অ্যাপটি এখনো Google Play Console-এ পাবলিশ করা না থাকায় উপরের Direct App Link দিয়েই সবাই ব্যবহার করতে পারবেন'}
                </div>
              </div>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-1.5 shrink-0">
                {savedPlayStoreUrl && (
                  <button
                    type="button"
                    disabled={savingTwa}
                    onClick={() => void saveQuickPlayUrlValue('')}
                    title="Remove Play Store URL"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] font-semibold text-rose-300 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlayUrl((v) => !v);
                    setPlayEditFeedback(null);
                    setDraftPlayUrl(savedPlayStoreUrl);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="w-3 h-3 text-cyan-400" />
                  <span>
                    {editingPlayUrl
                      ? 'Cancel'
                      : savedPlayStoreUrl
                      ? 'Edit Play Link'
                      : 'Add Play Store Link'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {editingPlayUrl && isAdmin && (
            <form
              onSubmit={handleSaveQuickPlayUrl}
              className="rounded-lg bg-[#080D1A] border border-slate-800 p-3 space-y-2.5"
            >
              <label className="block text-[11px] font-medium text-slate-300">
                Google Play Console Live App URL (শুধুমাত্র Play Console-এ পাবলিশ করার পর এই লিংক দিন)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={draftPlayUrl}
                  onChange={(e) => setDraftPlayUrl(e.target.value)}
                  placeholder="https://play.google.com/store/apps/details?id=com.dipbhola.oltsync"
                  className="flex-1 min-w-[220px] rounded-lg bg-[#0D1426] border border-slate-700 px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    setDraftPlayUrl(buildPackagePlayStoreUrl(twaConfig.packageName))
                  }
                  className="px-2.5 py-2 rounded-lg bg-[#0D1426] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-300 cursor-pointer whitespace-nowrap"
                >
                  Use Package ID
                </button>
                <button
                  type="submit"
                  disabled={savingTwa}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {savingTwa && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Play Link</span>
                </button>
              </div>
              {playEditFeedback && (
                <div
                  className={`text-[11px] font-medium ${
                    playEditFeedback.type === 'err' ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {playEditFeedback.text}
                </div>
              )}
            </form>
          )}

          {savedPlayStoreUrl && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[210px] rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2 font-mono text-xs text-emerald-300 truncate select-all">
                {savedPlayStoreUrl}
              </div>

              <button
                type="button"
                onClick={() =>
                  void handleNativeShare(
                    'play-link',
                    savedPlayStoreUrl,
                    `${appTitle}\nGoogle Play Store ডাউনলোড লিংক:\n${savedPlayStoreUrl}`,
                    'Google Play Store link copied!'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share Play</span>
              </button>

              <a
                href={whatsappSavedPlayShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={() =>
                  void copyValue('play-link', savedPlayStoreUrl, 'Google Play Store link copied!')
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedKey === 'play-link' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* About This App */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-white">About this app</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {APP_CAPABILITIES.map((cap) => (
              <div
                key={cap.title}
                className="rounded-xl bg-[#0A101F] border border-slate-800 p-3 space-y-1"
              >
                <div className="text-xs font-semibold text-cyan-400">{cap.title}</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Expandable Google Play Console / Digital Asset Links (TWA) Binding */}
        <div className="rounded-xl bg-[#0A101F] border border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowTwaSettings((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-200 hover:bg-white/[0.03] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Google Play Console (TWA &amp; Digital Asset Links) Binding</span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                showTwaSettings ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showTwaSettings && (
            <form
              onSubmit={handleSaveTwaConfig}
              className="px-4 pb-4 pt-2 border-t border-slate-800 space-y-3 text-xs"
            >
              <p className="text-[11px] text-slate-300 leading-relaxed">
                আপনি যদি অ্যাপটি <strong>PWABuilder / Bubblewrap</strong> দিয়ে Google Play Console-এ প্রকাশ করতে চান, তবে নিচের ডোমেইনে Digital Asset Links ফাইল স্বয়ংক্রিয়ভাবে সক্রিয় থাকবে এবং Play Store লিংক যুক্ত করতে পারবেন:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10.5px]">
                <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-cyan-400 truncate">
                    {PUBLISHED_APP_ORIGIN}/.well-known/assetlinks.json
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue(
                        'assetlinks',
                        `${PUBLISHED_APP_ORIGIN}/.well-known/assetlinks.json`
                      )
                    }
                    className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'assetlinks' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-emerald-400 truncate">
                    {PUBLISHED_APP_ORIGIN}/manifest.json
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue('manifest', `${PUBLISHED_APP_ORIGIN}/manifest.json`)
                    }
                    className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    {copiedKey === 'manifest' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {isAdmin ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Android Package Name
                      </label>
                      <input
                        type="text"
                        value={draftPackage}
                        onChange={(e) => setDraftPackage(e.target.value)}
                        placeholder="com.dipbhola.oltsync"
                        className="w-full rounded-lg bg-[#080D1A] border border-slate-700 px-3 py-1.5 font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Google Play Store URL (Optional)
                      </label>
                      <input
                        type="text"
                        value={draftPlayUrl}
                        onChange={(e) => setDraftPlayUrl(e.target.value)}
                        placeholder="https://play.google.com/store/apps/details?id=..."
                        className="w-full rounded-lg bg-[#080D1A] border border-slate-700 px-3 py-1.5 font-mono text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Play App Signing SHA-256 Fingerprint
                    </label>
                    <input
                      type="text"
                      value={draftSha}
                      onChange={(e) => setDraftSha(e.target.value)}
                      placeholder="AA:BB:CC:DD:... (32 hex pairs from Play Console)"
                      className="w-full rounded-lg bg-[#080D1A] border border-slate-700 px-3 py-1.5 font-mono text-white"
                    />
                  </div>

                  {twaFeedback && (
                    <div className="text-[11px] text-emerald-400 font-medium">{twaFeedback}</div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (draftPackage.trim()) {
                          setDraftPlayUrl(buildPackagePlayStoreUrl(draftPackage.trim()));
                        }
                      }}
                      className="text-[11px] text-cyan-400 hover:underline cursor-pointer"
                    >
                      Generate Play Store URL from Package ID
                    </button>

                    <button
                      type="submit"
                      disabled={savingTwa}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingTwa && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                      <span>Save AssetLinks &amp; Play Config</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2 text-[11px] text-slate-400">
                  শুধুমাত্র অ্যাডমিন ইউজার Google Play Console / Package ও Play Store লিংক এডিট করতে পারবেন। আপনি ওপরের বাটন থেকে লিংক শেয়ার বা কপি করতে পারবেন।
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === 'landing') {
    return (
      <div className="min-h-screen bg-[#060A14] text-slate-100 flex items-center justify-center p-4 sm:p-6">
        {cardContent}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Published App Store Listing"
      className="fixed inset-0 z-[78] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
    >
      <div className="my-auto w-full max-w-3xl">{cardContent}</div>
    </div>
  );
};
