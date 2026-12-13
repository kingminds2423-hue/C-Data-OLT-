import React, { useEffect, useState } from 'react';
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
  X,
} from 'lucide-react';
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
}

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

export const PlayStoreAppModal: React.FC<PlayStoreAppModalProps> = ({
  mode,
  onEnterApp,
  onClose,
  isAdmin = true,
  companyName = 'Dip Bhola Network',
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
        const resolvedPlayUrl = (cfg.playStoreUrl || '').trim() || readLocalPlayStoreUrl();
        const mergedCfg: TwaConfigState = {
          ...cfg,
          playStoreUrl: resolvedPlayUrl,
        };
        setTwaConfig(mergedCfg);
        setDraftPackage(cfg.packageName || 'com.dipbhola.oltsync');
        setDraftSha((cfg.sha256Fingerprints || []).join(', '));
        setDraftPlayUrl(resolvedPlayUrl);
        if (cfg.playStoreUrl) {
          writeLocalPlayStoreUrl(cfg.playStoreUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const savedPlayStoreUrl = twaConfig.playStoreUrl.trim();
  const defaultPlayStoreUrl = buildPackagePlayStoreUrl(twaConfig.packageName);
  const effectivePlayStoreUrl = savedPlayStoreUrl || defaultPlayStoreUrl;
  const appTitle = `${companyName} — C-Data App`;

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
        // Ignore user-cancelled share sheet; fall back to copy on real errors
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    void copyValue(key, urlToShare, toastMessage);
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

  const handleSaveQuickPlayUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanedUrl = draftPlayUrl.trim();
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
        flashToast('Google Play Store share link saved!');
      }
    } catch {
      // Fallback to localStorage persistence if server is offline
      const nextCfg: TwaConfigState = {
        ...twaConfig,
        playStoreUrl: cleanedUrl,
        updatedAt: new Date().toISOString(),
      };
      setTwaConfig(nextCfg);
      writeLocalPlayStoreUrl(cleanedUrl);
      setEditingPlayUrl(false);
      flashToast('Saved locally in browser!');
    } finally {
      setSavingTwa(false);
    }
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

  const isDevOrBlocked = isInIframe || isDevPreviewHost || publicManifestReachable === false;

  const playStoreInviteText =
    `${appTitle}\nGoogle Play Store ডাউনলোড লিংক:\n${effectivePlayStoreUrl}`;

  const combinedInviteText =
    `${appTitle}\n\nGoogle Play Store:\n${effectivePlayStoreUrl}\n\nDirect Browser / App Install:\n${PUBLISHED_PLAY_STORE_LINK}`;

  const whatsappPlayShareUrl = `https://wa.me/?text=${encodeURIComponent(playStoreInviteText)}`;
  const whatsappCombinedShareUrl = `https://wa.me/?text=${encodeURIComponent(combinedInviteText)}`;
  const whatsappDirectShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `${appTitle} — Direct Install Link:\n${PUBLISHED_PLAY_STORE_LINK}`
  )}`;

  const cardContent = (
    <div className="w-full max-w-3xl rounded-2xl bg-[#0D1426] border border-slate-800 shadow-2xl overflow-hidden text-slate-100">
      {/* Top Store Navigation Bar */}
      <div className="px-5 py-3.5 bg-[#080D1A] border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/50 flex items-center justify-center shrink-0">
            <Store className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              App Store &amp; Google Play Share Hub
            </div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              {PUBLISHED_APP_ORIGIN.replace('https://', '')}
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
                <div className="text-[10.5px] text-slate-400 mt-0.5">Play &amp; PWA</div>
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
                সরাসরি Android Chrome-এ Published Store Link খুলুন
              </div>
              <p className="text-[11.5px] text-amber-200/85 leading-relaxed">
                {isInIframe
                  ? 'এখন অ্যাপটি প্রিভিউ ফ্রেমের ভেতরে খোলা আছে। Chrome-এ Play Store-এর মতো 1-Tap Install পেতে নিচের "Open Published Store Link" বাটনে চাপ দিয়ে সরাসরি ব্রাউজারে খুলুন।'
                  : 'অস্থায়ী Dev Preview (ais-dev) ডোমেইনে Chrome WebAPK ইনস্টল ব্লক করে। স্থায়ী Play Store-স্টাইল অ্যাপ ইনস্টলের জন্য নিচের Published Store Link সরাসরি Chrome-এ ওপেন করুন।'}
              </p>
            </div>
          </div>
        )}

        {/* Primary Google Play Emerald Install CTA + Secondary Actions */}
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
              href={PUBLISHED_PLAY_STORE_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[220px] inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-lg transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open Published Store Link in Chrome</span>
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

          <a
            href={effectivePlayStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0A101F] hover:bg-slate-800 border border-emerald-500/45 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Store className="w-4 h-4 text-emerald-400" />
            <span>Open Google Play</span>
          </a>

          <button
            type="button"
            onClick={onEnterApp}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0A101F] hover:bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4 text-cyan-400" />
            <span>Open Dashboard</span>
          </button>
        </div>

        {/* Dedicated Google Play Store Share Link Section */}
        <div className="rounded-xl bg-[#0A101F] border border-emerald-500/35 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                <Store className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  Google Play Store Share Link
                </div>
                <div className="text-[11px] text-slate-400">
                  {savedPlayStoreUrl
                    ? 'Saved Google Play Store URL · শেয়ার বা কপি করতে নিচের বাটন ব্যবহার করুন'
                    : `Package ID (${twaConfig.packageName || 'com.dipbhola.oltsync'}) থেকে তৈরি Play Store লিংক`}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                  savedPlayStoreUrl
                    ? 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                    : 'text-cyan-300 border-cyan-500/35 bg-cyan-500/10'
                }`}
              >
                {savedPlayStoreUrl ? 'Play Store Linked' : 'Package Link'}
              </span>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlayUrl((v) => !v);
                    setPlayEditFeedback(null);
                    setDraftPlayUrl(savedPlayStoreUrl || defaultPlayStoreUrl);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#11192E] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="w-3 h-3 text-cyan-400" />
                  <span>{editingPlayUrl ? 'Cancel' : 'Edit Play Link'}</span>
                </button>
              )}
            </div>
          </div>

          {editingPlayUrl && isAdmin && (
            <form
              onSubmit={handleSaveQuickPlayUrl}
              className="rounded-lg bg-[#080D1A] border border-slate-800 p-3 space-y-2.5"
            >
              <label className="block text-[11px] font-medium text-slate-300">
                Google Play Store App URL (Play Console থেকে পাওয়া লিংক পেস্ট করুন)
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
                  onClick={() => setDraftPlayUrl(defaultPlayStoreUrl)}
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

          {/* Live Google Play Store URL + Share Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[210px] rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2 font-mono text-xs text-emerald-300 truncate select-all">
              {effectivePlayStoreUrl}
            </div>

            <button
              type="button"
              onClick={() =>
                void handleNativeShare(
                  'play-link',
                  effectivePlayStoreUrl,
                  playStoreInviteText,
                  'Google Play Store link copied!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Play Link</span>
            </button>

            <a
              href={whatsappPlayShareUrl}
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
                void copyValue('play-link', effectivePlayStoreUrl, 'Google Play Store link copied!')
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

          {/* Combined Invite Bar (Play Store + Direct Install together) */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-400">
              গ্রাহক বা টিম মেম্বারকে Play Store ও Direct Install দুটি লিংক একসাথে পাঠাতে পারেন:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyValue(
                    'combined-invite',
                    combinedInviteText,
                    'Play Store + Direct App invite copied!'
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'combined-invite' ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Invite Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-cyan-400" />
                    <span>Copy Both Links</span>
                  </>
                )}
              </button>

              <a
                href={whatsappCombinedShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold whitespace-nowrap"
              >
                <Send className="w-3 h-3" />
                <span>WhatsApp Both</span>
              </a>
            </div>
          </div>
        </div>

        {/* Direct WebAPK / Published Browser App Link Box */}
        <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <Link2 className="w-3.5 h-3.5 text-cyan-400" />
              Direct App Install Link (Chrome / Safari WebAPK — Play Store ছাড়াও সরাসরি ইনস্টল)
            </span>
            <span className="text-[11px] font-mono text-cyan-300 whitespace-nowrap">
              Direct WebAPK
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[200px] rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2 font-mono text-xs text-cyan-300 truncate select-all">
              {PUBLISHED_PLAY_STORE_LINK}
            </div>

            <button
              type="button"
              onClick={() =>
                void handleNativeShare(
                  'store-link',
                  PUBLISHED_PLAY_STORE_LINK,
                  `Install ${appTitle} on Android, iOS or Desktop`,
                  'Direct app link copied!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <a
              href={whatsappDirectShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <span>WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() =>
                void copyValue('store-link', PUBLISHED_PLAY_STORE_LINK, 'Direct app link copied!')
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
