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
  RefreshCw,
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
}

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

export const PlayStoreAppModal: React.FC<PlayStoreAppModalProps> = ({
  mode,
  onEnterApp,
  onClose,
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
  const [showTwaSettings, setShowTwaSettings] = useState(false);
  const [twaConfig, setTwaConfig] = useState<TwaConfigState>({
    packageName: 'com.dipbhola.oltsync',
    sha256Fingerprints: [],
    playStoreUrl: '',
  });
  const [draftPackage, setDraftPackage] = useState('com.dipbhola.oltsync');
  const [draftSha, setDraftSha] = useState('');
  const [draftPlayUrl, setDraftPlayUrl] = useState('');
  const [savingTwa, setSavingTwa] = useState(false);
  const [twaFeedback, setTwaFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/pwa/twa-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok || !data.config) return;
        const cfg = data.config as TwaConfigState;
        setTwaConfig(cfg);
        setDraftPackage(cfg.packageName || 'com.dipbhola.oltsync');
        setDraftSha((cfg.sha256Fingerprints || []).join(', '));
        setDraftPlayUrl(cfg.playStoreUrl || '');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard?.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNativeShare = async () => {
    const urlToShare = twaConfig.playStoreUrl || PUBLISHED_PLAY_STORE_LINK;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Dip Bhola OLT & Billing Sync App',
          text: 'Install Dip Bhola OLT & Billing Sync App on Android, iOS or Desktop',
          url: urlToShare,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    void copyValue('store-link', urlToShare);
  };

  const handleSaveTwaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTwa(true);
    setTwaFeedback(null);
    try {
      const fingerprints = draftSha
        .split(/[\s,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const res = await fetch('/api/pwa/twa-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageName: draftPackage.trim(),
          sha256Fingerprints: fingerprints,
          playStoreUrl: draftPlayUrl.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setTwaFeedback(json.error || 'Unable to save TWA configuration.');
      } else {
        setTwaConfig(json.config);
        setDraftPlayUrl(json.config.playStoreUrl || '');
        setTwaFeedback('Saved! /.well-known/assetlinks.json is now live for Google Play TWA.');
      }
    } catch {
      setTwaFeedback('Network error saving configuration.');
    } finally {
      setSavingTwa(false);
    }
  };

  const isDevOrBlocked = isInIframe || isDevPreviewHost || publicManifestReachable === false;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Dip Bhola OLT & Billing Sync App ইনস্টল লিংক:\n${
      twaConfig.playStoreUrl || PUBLISHED_PLAY_STORE_LINK
    }`
  )}`;

  const cardContent = (
    <div className="w-full max-w-3xl rounded-2xl bg-[#140F38] border border-[#342B75] shadow-2xl overflow-hidden text-slate-100">
      {/* Top Store Navigation Bar */}
      <div className="px-5 py-3.5 bg-[#0F0B2B] border-b border-[#2A2262] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#01875F]/20 border border-[#01875F]/60 flex items-center justify-center shrink-0">
            <Store className="w-4 h-4 text-[#34D399]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              Published App Store Page (Google Play Style)
            </div>
            <div className="text-[11px] font-mono text-[#9E97C8] truncate">
              {PUBLISHED_APP_ORIGIN.replace('https://', '')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'landing' ? (
            <button
              type="button"
              onClick={onEnterApp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#231B59] hover:bg-[#31267B] border border-[#43369E] text-xs font-semibold text-white cursor-pointer"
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
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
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
            alt="Dip Bhola OLT & Billing Sync App Icon"
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border border-[#3C3285] shadow-lg bg-[#0C0926] shrink-0 object-cover"
          />

          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight leading-tight">
                Dip Bhola OLT &amp; Billing Sync
              </h1>
              <div className="text-xs font-medium text-[#34D399] mt-1">
                Dip Bhola ISP Network · Official Published App
              </div>
            </div>

            {/* 3-Column Technical Specs (Factual Metadata, Tabular Formatting) */}
            <div className="grid grid-cols-3 divide-x divide-[#2D2468] rounded-xl bg-[#0E0A29] border border-[#292061] py-2.5 text-center">
              <div className="px-2">
                <div className="text-xs font-semibold text-white">Android · iOS</div>
                <div className="text-[10.5px] text-[#9E97C8] mt-0.5">Desktop PWA</div>
              </div>
              <div className="px-2">
                <div className="text-xs font-semibold text-white font-mono tabular-nums">
                  {manifestStatus === 'valid' && swStatus === 'active' ? 'Verified' : 'WebAPK'}
                </div>
                <div className="text-[10.5px] text-[#9E97C8] mt-0.5">Offline Ready</div>
              </div>
              <div className="px-2">
                <div className="text-xs font-semibold text-emerald-300 font-mono tabular-nums">
                  HTTPS
                </div>
                <div className="text-[10.5px] text-[#9E97C8] mt-0.5">Auto-Updating</div>
              </div>
            </div>
          </div>
        </div>

        {/* Context Warning if opened inside Preview Iframe or Dev Proxy */}
        {!isInstalled && isDevOrBlocked && (
          <div className="rounded-xl bg-amber-500/12 border border-amber-400/45 p-3.5 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <div className="font-semibold text-amber-100">
                সরাসরি Android Chrome-এ Published Store Link খুলুন
              </div>
              <p className="text-[11.5px] text-amber-100/85 leading-relaxed">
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
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#01875F] hover:bg-[#029D6F] text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Open Installed App</span>
            </button>
          ) : isDevOrBlocked ? (
            <a
              href={PUBLISHED_PLAY_STORE_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[220px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#01875F] hover:bg-[#029D6F] text-white text-sm font-bold shadow-lg transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open Published Store Link in Chrome</span>
            </a>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => openHelperModal('ios-manual')}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#01875F] hover:bg-[#029D6F] text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <Smartphone className="w-4 h-4" />
              <span>Install on iPhone / iPad (Safari Share → Add)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void install()}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#01875F] hover:bg-[#029D6F] text-white text-sm font-bold shadow-lg cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{isInstallable ? 'Install App' : 'Install / Add to Home Screen'}</span>
            </button>
          )}

          {twaConfig.playStoreUrl && (
            <a
              href={twaConfig.playStoreUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-[#1E1752] hover:bg-[#29206D] border border-emerald-400/50 text-emerald-200 text-xs font-semibold"
            >
              <Store className="w-4 h-4 text-emerald-400" />
              <span>Google Play Listing</span>
            </a>
          )}

          <button
            type="button"
            onClick={onEnterApp}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-[#1C164D] hover:bg-[#261E66] border border-[#3B3085] text-slate-100 text-xs font-semibold cursor-pointer"
          >
            <Globe className="w-4 h-4 text-cyan-300" />
            <span>Open Dashboard</span>
          </button>
        </div>

        {/* Published Shareable Store Link Box */}
        <div className="rounded-xl bg-[#0E0A29] border border-[#2C2366] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#C4BEE8]">
              Published App Store Link (সবাইকে শেয়ার ও সরাসরি ইনস্টলের লিংক)
            </span>
            <span className="text-[11px] font-mono text-emerald-300">
              {twaConfig.playStoreUrl ? 'Play Store + WebAPK Linked' : 'WebAPK Store Link'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[200px] rounded-lg bg-[#181242] border border-[#312774] px-3 py-2 font-mono text-xs text-emerald-300 truncate">
              {twaConfig.playStoreUrl || PUBLISHED_PLAY_STORE_LINK}
            </div>

            <button
              type="button"
              onClick={() =>
                void copyValue('store-link', twaConfig.playStoreUrl || PUBLISHED_PLAY_STORE_LINK)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white text-xs font-semibold cursor-pointer"
            >
              {copiedKey === 'store-link' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-200 text-xs font-semibold"
            >
              <span>WhatsApp</span>
            </a>
          </div>
        </div>

        {/* About This App */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-white">About this app</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {APP_CAPABILITIES.map((cap) => (
              <div
                key={cap.title}
                className="rounded-xl bg-[#0E0A29] border border-[#28205C] p-3 space-y-1"
              >
                <div className="text-xs font-semibold text-cyan-300">{cap.title}</div>
                <p className="text-[11px] text-[#B5AFDA] leading-relaxed">{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Expandable Google Play Console / Digital Asset Links (TWA) Binding */}
        <div className="rounded-xl bg-[#0E0A29] border border-[#28205C] overflow-hidden">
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
              className={`w-4 h-4 text-[#9E97C8] transition-transform ${
                showTwaSettings ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showTwaSettings && (
            <form onSubmit={handleSaveTwaConfig} className="px-4 pb-4 pt-2 border-t border-[#241D54] space-y-3 text-xs">
              <p className="text-[11px] text-[#B5AFDA] leading-relaxed">
                আপনি যদি অ্যাপটি <strong>PWABuilder / Bubblewrap</strong> দিয়ে Google Play Console-এ প্রকাশ করতে চান, তবে নিচের ডোমেইনে Digital Asset Links ফাইল স্বয়ংক্রিয়ভাবে সক্রিয় থাকবে এবং Play Store লিংক যুক্ত করতে পারবেন:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10.5px]">
                <div className="rounded-lg bg-[#16103D] border border-[#2E2569] px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-cyan-300 truncate">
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
                <div className="rounded-lg bg-[#16103D] border border-[#2E2569] px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-emerald-300 truncate">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    Android Package Name
                  </label>
                  <input
                    type="text"
                    value={draftPackage}
                    onChange={(e) => setDraftPackage(e.target.value)}
                    placeholder="com.dipbhola.oltsync"
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    Google Play Store URL (Optional)
                  </label>
                  <input
                    type="text"
                    value={draftPlayUrl}
                    onChange={(e) => setDraftPlayUrl(e.target.value)}
                    placeholder="https://play.google.com/store/apps/details?id=..."
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#9E97C8] mb-1">
                  Play App Signing SHA-256 Fingerprint
                </label>
                <input
                  type="text"
                  value={draftSha}
                  onChange={(e) => setDraftSha(e.target.value)}
                  placeholder="AA:BB:CC:DD:... (32 hex pairs from Play Console)"
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white"
                />
              </div>

              {twaFeedback && (
                <div className="text-[11px] text-emerald-300 font-medium">{twaFeedback}</div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (draftPackage.trim()) {
                      setDraftPlayUrl(
                        `https://play.google.com/store/apps/details?id=${encodeURIComponent(
                          draftPackage.trim()
                        )}`
                      );
                    }
                  }}
                  className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                >
                  Generate Play Store URL from Package ID
                </button>

                <button
                  type="submit"
                  disabled={savingTwa}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#01875F] hover:bg-[#029D6F] text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingTwa && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save AssetLinks &amp; Play Config</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === 'landing') {
    return (
      <div className="min-h-screen bg-[#0C0926] text-slate-100 flex items-center justify-center p-4 sm:p-6">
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
