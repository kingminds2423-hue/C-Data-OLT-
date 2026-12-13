import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  HelpCircle,
  Lock,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Store,
  WifiOff,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  PUBLISHED_PLAY_STORE_LINK,
  triggerOpenPlayStoreModal,
} from '../utils/appStoreLinks';
import { PwaFailureReason, usePWAInstall } from '../utils/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const {
    isOnline,
    serverState,
    isInstalled,
    isDevPreviewHost,
    suggestedSharedUrl,
    openHelperModal,
  } = usePWAInstall();
  const [dismissedDevTip, setDismissedDevTip] = useState<boolean>(() => {
    try {
      return localStorage.getItem('olt_dismissed_dev_tip_v1') === '1';
    } catch {
      return false;
    }
  });
  const [copiedProd, setCopiedProd] = useState(false);

  if (!isOnline) {
    return (
      <div
        role="status"
        className="bg-amber-500/20 border-b border-amber-400/50 text-amber-100 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium"
      >
        <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        <span>
          অফলাইন মোড — সংরক্ষিত OLT ও কাস্টমার তথ্য প্রদর্শিত হচ্ছে। নেটওয়ার্ক ফিরলে অটো-সিঙ্ক হবে।
        </span>
      </div>
    );
  }

  if (serverState === 'waking') {
    return (
      <div
        role="status"
        className="bg-sky-500/15 border-b border-sky-400/40 text-sky-100 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium"
      >
        <RefreshCw className="w-3.5 h-3.5 text-sky-300 shrink-0 animate-spin" />
        <span>
          সার্ভার স্লিপ মোড থেকে জেগে উঠছে... সংরক্ষিত OLT ও কাস্টমার ডেটা দিয়ে এখনই কাজ করতে পারবেন।
        </span>
      </div>
    );
  }

  if (isInstalled && isDevPreviewHost && suggestedSharedUrl && !dismissedDevTip) {
    return (
      <div
        role="status"
        className="bg-amber-500/15 border-b border-amber-400/45 text-amber-100 px-4 py-2 flex flex-wrap items-center justify-center gap-2 text-xs"
      >
        <ShieldAlert className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        <span>
          সতর্কতা: এই অ্যাপটি অস্থায়ী <span className="font-mono">ais-dev</span> লিংক থেকে ইনস্টল করা — Google AI Studio বন্ধ থাকলে কিছু সময় পর সার্ভার স্লিপ হয়ে যায়। স্থায়ীভাবে চালাতে Published (<span className="font-mono">ais-pre</span>) লিংক থেকে ইনস্টল করুন।
        </span>
        <a
          href={suggestedSharedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
        >
          <span>Open Published App</span>
        </a>
        <button
          type="button"
          onClick={() => {
            try {
              void navigator.clipboard?.writeText(suggestedSharedUrl);
              setCopiedProd(true);
              setTimeout(() => setCopiedProd(false), 2200);
            } catch {
              // ignore clipboard errors
            }
          }}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedProd ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copiedProd ? 'Copied!' : 'Copy Link'}</span>
        </button>
        <button
          type="button"
          onClick={() => openHelperModal('dev-proxy-auth-block')}
          className="px-2 py-0.5 rounded bg-amber-500/25 hover:bg-amber-500/40 text-amber-100 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          Fix Guide
        </button>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem('olt_dismissed_dev_tip_v1', '1');
            } catch {
              // ignore storage errors
            }
            setDismissedDevTip(true);
          }}
          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          বুঝেছি
        </button>
      </div>
    );
  }

  return null;
};

export const SWUpdateToast: React.FC = () => {
  const {
    updateAvailable,
    updateVersion,
    updateToastDismissed,
    updatingApp,
    applyAppUpdate,
    dismissUpdateToast,
  } = usePWAInstall();

  if (!updateAvailable || updateToastDismissed) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-[75] max-w-md rounded-2xl bg-[#181244]/95 backdrop-blur-md border border-cyan-400/55 px-4 py-3.5 shadow-2xl text-slate-100 flex items-start gap-3"
    >
      <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/45 flex items-center justify-center shrink-0 mt-0.5">
        <RefreshCw className={`w-4 h-4 text-cyan-300 ${updatingApp ? 'animate-spin' : ''}`} />
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-white flex items-center gap-2 flex-wrap">
            <span>New App Version Available</span>
            {updateVersion && (
              <span className="text-[10px] font-mono text-cyan-200 bg-cyan-500/20 border border-cyan-400/35 px-1.5 py-0.5 rounded">
                {updateVersion}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={dismissUpdateToast}
            aria-label="Dismiss update notification"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          নতুন ডিপ্লয়মেন্ট আপডেট প্রস্তুত রয়েছে। সর্বশেষ ফিচার ও ডেটা সিঙ্ক নিশ্চিত করতে অ্যাপটি রিফ্রেশ করুন।
        </p>
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => void applyAppUpdate()}
            disabled={updatingApp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-60 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${updatingApp ? 'animate-spin' : ''}`} />
            <span>{updatingApp ? 'Refreshing...' : 'Refresh Now'}</span>
          </button>
          <button
            type="button"
            onClick={dismissUpdateToast}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-medium cursor-pointer transition"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
};

function describeFailureBanner(
  reason: PwaFailureReason,
  message: string | null,
  isInIframe: boolean,
  isIOS: boolean
): { title: string; subtitle: string } {
  if (reason === 'iframe-context' || isInIframe) {
    return {
      title: 'অ্যাপটি এমবেডেড Preview Frame (Iframe)-এ খোলা আছে',
      subtitle:
        message ||
        'AI Studio বা ইন-অ্যাপ ব্রাউজার ফ্রেমের ভেতর থেকে Chrome "Install App" অনুমোদন করে না ("This app cannot be installed" দেখায়)। নিচের কপি বাটন দিয়ে URL-টি সরাসরি Android Chrome-এর নতুন ট্যাবে খুলুন।',
    };
  }
  if (reason === 'dev-proxy-auth-block') {
    return {
      title: 'Dev Preview URL (ais-dev) Chrome WebAPK ইনস্টল ব্লক করছে',
      subtitle:
        message ||
        'অস্থায়ী ais-dev লগইন-প্রক্সির কারণে Google WebAPK সার্ভার /manifest.json পড়তে পারে না — ফলে "This app cannot be installed" (ধূসর R আইকন) বা WebAPK খুললে "404 Page not found" দেখায়। আগে পুরোনো অ্যাপ আইকন Uninstall করুন এবং Shared/Published App URL বা "Create shortcut" ব্যবহার করুন।',
    };
  }
  if (reason === 'sw-error') {
    return {
      title: 'Service Worker রেজিস্ট্রেশন ব্যর্থ হয়েছে',
      subtitle:
        message ||
        'অফলাইন সার্ভিস ওয়ার্কার (sw.js) চালু না হলে Chrome অ্যাপ ইনস্টল ব্লক করে দেয়। Chrome Site Settings থেকে ক্যাশ রিসেট করে আবার রিলোড দিন।',
    };
  }
  if (reason === 'manifest-invalid') {
    return {
      title: 'Web App Manifest যাচাইয়ে সমস্যা পাওয়া গেছে',
      subtitle:
        message ||
        'Manifest (/manifest.json) বা আইকন ফাইল পুরোপুরি লোড হয়নি। নিচের "Refresh Manifest & SW" চাপুন অথবা Chrome সাইট ক্যাশ ক্লিয়ার করুন।',
    };
  }
  if (reason === 'prompt-dismissed') {
    return {
      title: 'ইনস্টল প্রম্পট বাতিল বা ব্লক করা হয়েছে',
      subtitle:
        message ||
        'আপনি আগে Cancel করে থাকলে Chrome সাময়িকভাবে অটো পপআপ লুকিয়ে রাখে। Chrome-এর ⋮ মেনু → Add to Home screen → Install থেকে পুনরায় যোগ করতে পারবেন।',
    };
  }
  if (reason === 'prompt-error') {
    return {
      title: 'ব্রাউজার ইনস্টল প্রক্রিয়া ব্যর্থ হয়েছে',
      subtitle:
        message ||
        'Chrome WebAPK তৈরি করার সময় ত্রুটি হয়েছে। পুরোনো হোম স্ক্রিন শর্টকাট মুছে এবং Chrome Site Settings ক্লিয়ার করে পুনরায় চেষ্টা করুন।',
    };
  }
  if (reason === 'ios-manual' || isIOS) {
    return {
      title: 'iPhone / iPad Safari-তে ম্যানুয়াল ইনস্টল প্রয়োজন',
      subtitle:
        'iOS Safari-তে সরাসরি Install পপআপ নেই — নিচের নির্দেশনা অনুযায়ী Share → Add to Home Screen ব্যবহার করুন।',
    };
  }
  return {
    title: 'PWA ইনস্টলে সমস্যা বা Chrome-এ অপশন পাওয়া যাচ্ছে না?',
    subtitle:
      message ||
      'যদি "This app cannot be installed" দেখায় বা ইনস্টল করা অ্যাপ পুনরায় চালু না হয়, নিচের Chrome Settings ও Manifest গাইড অনুসরণ করুন।',
  };
}

export const PWAInstallHelperModal: React.FC = () => {
  const {
    helperModalOpen,
    closeHelperModal,
    isInstallable,
    isInstalled,
    isIOS,
    isInIframe,
    isAiStudioWrapper,
    isSecureContext,
    isDevPreviewHost,
    suggestedSharedUrl,
    publicManifestReachable,
    updateAvailable,
    updatingApp,
    resettingCache,
    swStatus,
    swError,
    manifestStatus,
    manifestDetails,
    storagePersisted,
    failureReason,
    failureMessage,
    isRechecking,
    install,
    recheckDiagnostics,
    applyAppUpdate,
    resetPwaAndReload,
  } = usePWAInstall();

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSharedUrl, setCopiedSharedUrl] = useState(false);
  const [copiedStoreUrl, setCopiedStoreUrl] = useState(false);
  const [activeGuideTab, setActiveGuideTab] = useState<'chrome' | 'manifest'>('chrome');

  if (!helperModalOpen) return null;

  const banner = describeFailureBanner(failureReason, failureMessage, isInIframe, isIOS);
  const appOriginUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    try {
      if (navigator.clipboard && appOriginUrl) {
        await navigator.clipboard.writeText(appOriginUrl);
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2500);
      }
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const handleCopySharedUrl = async () => {
    try {
      if (navigator.clipboard && suggestedSharedUrl) {
        await navigator.clipboard.writeText(suggestedSharedUrl);
        setCopiedSharedUrl(true);
        setTimeout(() => setCopiedSharedUrl(false), 2500);
      }
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const renderCheckPill = (ok: boolean, warn: boolean, label: string, detail: string) => (
    <div
      className={`rounded-lg border px-3 py-2 flex items-start gap-2.5 text-xs ${
        ok
          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
          : warn
          ? 'bg-amber-500/10 border-amber-500/40 text-amber-100'
          : 'bg-rose-500/12 border-rose-500/45 text-rose-100'
      }`}
    >
      {ok ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
      ) : warn ? (
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <div className="font-semibold text-[11.5px] leading-tight">{label}</div>
        <div className="text-[10.5px] opacity-85 mt-0.5 break-words">{detail}</div>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-helper-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
    >
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[#140F38] border border-[#3B3085] shadow-2xl text-slate-100">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3.5 bg-[#191347] border-b border-[#2E256D]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h2 id="pwa-helper-title" className="text-sm font-semibold text-white truncate">
                PWA Install Troubleshooter &amp; Chrome Guide
              </h2>
              <p className="text-[11px] text-[#A8A1D1] truncate">
                অ্যাপ ইনস্টল সমস্যা সমাধান, Chrome Settings ও Manifest পারমিশন গাইড
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeHelperModal}
            aria-label="Close PWA Helper Modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Detected Issue Banner */}
          <div className="rounded-xl bg-amber-500/12 border border-amber-400/45 p-3.5 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs min-w-0">
              <div className="font-semibold text-amber-100">{banner.title}</div>
              <p className="text-amber-100/85 leading-relaxed text-[11.5px]">{banner.subtitle}</p>
            </div>
          </div>

          {/* Specific Fix for "Please wait while your application starts..." / "Failed to initialize applet" */}
          <div className="rounded-xl bg-rose-500/12 border border-rose-400/45 p-3.5 space-y-1.5 text-xs">
            <div className="font-semibold text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                Google AI Studio না খুললে অ্যাপ না চলা (&quot;Please wait while your application starts...&quot;) সমাধান:
              </span>
            </div>
            <p className="text-[11.5px] text-rose-100/90 leading-relaxed">
              যদি কিছুক্ষণ কাজ করার পর বা AI Studio বন্ধ করলে <strong>&quot;Please wait while your application starts...&quot;</strong> দেখায় এবং AI Studio না খোলা পর্যন্ত না চলে, তবে অ্যাপটি অস্থায়ী <code className="px-1 py-0.5 rounded bg-black/35 text-rose-200">ais-dev</code> প্রিভিউ লিংক থেকে ইনস্টল হয়েছে।
              {isAiStudioWrapper ? ' (এখনো অ্যাপটি AI Studio ফ্রেমের ভেতরে খোলা আছে।)' : ''}
            </p>
            <ol className="list-decimal list-inside text-[11px] text-rose-100/85 space-y-1">
              <li>
                <strong>ক্রেডিট কার্ড না থাকলে (Publish ছাড়াই):</strong> বর্তমান লিংকটি সরাসরি <strong>Google Chrome</strong>-এ খুলে Chrome মেনু (⋮) → <strong>Add to Home screen → Create shortcut</strong> ব্যবহার করুন এবং একবার পুরো ড্যাশবোর্ড লোড করুন (তাহলে অফলাইন ক্যাশ ও Firebase সিঙ্ক সেভ হয়ে যাবে)।
              </li>
              <li>
                অথবা AI Studio থেকে প্রজেক্টটি ডাউনলোড/GitHub-এ নিয়ে ফ্রি Node.js হোস্টিংয়ে (যেমন Render) ডিপ্লয় করতে পারেন।
              </li>
              <li>পুরোনো ক্যাশ আটকে থাকলে নিচের <strong>Reset App Cache &amp; SW</strong> চাপুন, তারপর রিলোড দিন।</li>
            </ol>
          </div>

          {/* Play Store-style Published App Store Link */}
          <div className="rounded-xl bg-[#01875F]/15 border border-[#01875F]/55 p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[10.5px] uppercase tracking-wider text-emerald-300 font-semibold flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5" />
                <span>Play Store-Style Published App Link (1-Tap Install Page)</span>
              </div>
              <div className="text-xs font-mono text-emerald-100 truncate mt-0.5">
                {PUBLISHED_PLAY_STORE_LINK}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  try {
                    navigator.clipboard?.writeText(PUBLISHED_PLAY_STORE_LINK);
                    setCopiedStoreUrl(true);
                    setTimeout(() => setCopiedStoreUrl(false), 2500);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#01875F] hover:bg-[#029D6F] text-white text-xs font-semibold cursor-pointer transition"
              >
                {copiedStoreUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedStoreUrl ? 'Copied!' : 'Copy Store Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  closeHelperModal();
                  triggerOpenPlayStoreModal();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
            </div>
          </div>

          {/* Standalone / Shared App URL Copy Boxes */}
          {suggestedSharedUrl && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/40 p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] uppercase tracking-wider text-emerald-300 font-semibold">
                  Shared / Published App URL (AI Studio-তে Share/Publish করার পর চালু হবে)
                </div>
                <div className="text-xs font-mono text-emerald-100 truncate mt-0.5">
                  {suggestedSharedUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopySharedUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/45 border border-emerald-400/55 text-emerald-100 text-xs font-medium shrink-0 cursor-pointer transition"
              >
                {copiedSharedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Shared URL</span>
                  </>
                )}
              </button>
            </div>
          )}

          {appOriginUrl && (
            <div className="rounded-xl bg-[#0F0B2B] border border-[#2C2366] p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] uppercase tracking-wider text-[#9E97C8] font-semibold">
                  Current App URL (সরাসরি Chrome-এ খুলুন)
                </div>
                <div className="text-xs font-mono text-cyan-300 truncate mt-0.5">
                  {appOriginUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/45 text-cyan-100 text-xs font-medium shrink-0 cursor-pointer transition"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy App URL</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Live System Diagnostics */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#B6AFDF]">
                Live Install Readiness Check
              </span>
              <button
                type="button"
                onClick={() => void recheckDiagnostics()}
                disabled={isRechecking}
                className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isRechecking ? 'animate-spin' : ''}`} />
                <span>{isRechecking ? 'Checking...' : 'Re-check & Repair'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {renderCheckPill(
                isSecureContext && !isInIframe && publicManifestReachable !== false,
                publicManifestReachable === false && isDevPreviewHost,
                isInIframe
                  ? 'Blocked: Inside Preview Iframe'
                  : publicManifestReachable === false
                  ? 'WebAPK Proxy Auth Protected'
                  : 'Top-Level Chrome Window',
                isInIframe
                  ? 'Iframe-এর ভেতর Install কাজ করে না — URL কপি করে Chrome ট্যাবে খুলুন।'
                  : publicManifestReachable === false
                  ? 'প্রাইভেট Dev URL কুকি ছাড়া Manifest ব্লক করছে (তাই Install ব্যর্থ বা 404 হয়)। Shared URL বা Create shortcut ব্যবহার করুন।'
                  : isSecureContext
                  ? 'HTTPS ও পাবলিক Manifest fetch প্রস্তুত।'
                  : 'HTTPS কানেকশন প্রয়োজন।'
              )}
              {renderCheckPill(
                swStatus === 'active',
                swStatus === 'registering' || swStatus === 'checking',
                `Service Worker: ${swStatus === 'active' ? 'Active' : swStatus}`,
                swError ||
                  (swStatus === 'active'
                    ? 'অফলাইন ক্যাশ ও অটো-আপডেট প্রস্তুত।'
                    : 'অপেক্ষা করুন বা Re-check & Repair চাপুন।')
              )}
              {renderCheckPill(
                manifestStatus === 'valid',
                manifestStatus === 'checking',
                `Manifest: ${manifestStatus === 'valid' ? 'Verified' : manifestStatus}`,
                manifestDetails?.error ||
                  (manifestDetails
                    ? `id="${manifestDetails.id || '/'}" · ${manifestDetails.display || 'standalone'} · Icons: ${
                        manifestDetails.has192 && manifestDetails.has512 ? '192 & 512 PNG OK' : 'Incomplete'
                      }`
                    : '/manifest.json লোড হচ্ছে...')
              )}
              {renderCheckPill(
                storagePersisted === true,
                storagePersisted === null,
                storagePersisted ? 'Persistent Storage: Granted' : 'Site Storage: Standard',
                storagePersisted
                  ? 'অ্যাপ বন্ধ করে খুললেও ডেটা মুছে যাবে না।'
                  : 'Re-check & Repair বাটনে চাপলে Chrome স্টোরেজ লক/সেভ করতে সহায়তা করবে।'
              )}
            </div>
          </div>

          {/* Guide Tab Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F0B2B] border border-[#2B2261]">
            <button
              type="button"
              onClick={() => setActiveGuideTab('chrome')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeGuideTab === 'chrome'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Re-Add via Chrome Settings</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveGuideTab('manifest')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeGuideTab === 'manifest'
                  ? 'bg-violet-600 text-white shadow'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Manifest &amp; Permissions</span>
            </button>
          </div>

          {activeGuideTab === 'chrome' ? (
            <div className="rounded-xl bg-[#1B154A] border border-[#312774] p-4 space-y-2.5 text-xs">
              {isIOS ? (
                <ol className="list-decimal list-inside space-y-2 text-[#D8D3F4] leading-relaxed">
                  <li>
                    Safari ব্রাউজারের নিচের বারে <strong>Share (↑)</strong> আইকনে ট্যাপ করুন।
                  </li>
                  <li>
                    নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।
                  </li>
                  <li>
                    অ্যাপের নাম যাচাই করে <strong>Add</strong> চাপুন — এরপর হোম স্ক্রিন থেকে ফুল-স্ক্রিনে ওপেন হবে।
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal list-inside space-y-2 text-[#D8D3F4] leading-relaxed">
                  <li>
                    <strong>৪০৪ (404 Page not found) বা পুরোনো অ্যাপ ফিক্স:</strong> হোম স্ক্রিনে আগে ইনস্টল করা শর্টকাট/অ্যাপ আইকনে চেপে ধরে <strong>Uninstall / Remove</strong> করুন (পুরোনো অস্থায়ী dev-লিঙ্ক থেকে ইনস্টল করা WebAPK খুললে ৪০৪ দেখায়)।
                  </li>
                  <li>
                    {suggestedSharedUrl ? (
                      <>
                        উপরের <strong>Copy Shared URL</strong> (অথবা AI Studio-তে অ্যাপটি <strong>Share / Publish</strong> করে পাওয়া লিঙ্ক) সরাসরি <strong>Google Chrome</strong>-এ ওপেন করুন।
                      </>
                    ) : (
                      <>
                        সরাসরি <strong>Google Chrome</strong>-এ Published অ্যাপ লিঙ্কটি ওপেন করুন (AI Studio প্রিভিউ ফ্রেম বা Facebook ব্রাউজার নয়)।
                      </>
                    )}
                  </li>
                  <li>
                    Chrome-এর <strong>⋮ Menu → Settings → Site settings → All sites</strong> (বা অ্যাড্রেস বারের <strong>Lock/Tune আইকন</strong>) থেকে পুরোনো সাইট ক্যাশ <strong>Clear &amp; reset</strong> করে রিলোড করুন।
                  </li>
                  <li>
                    এবার <strong>⋮ Menu → Add to Home screen → Install</strong> চাপুন। যদি প্রাইভেট <code className="text-cyan-300">ais-dev</code> URL-এ Chrome-এর WebAPK অপশনে <em>&quot;This app cannot be installed&quot;</em> দেখায়, তবে নিচের <strong>Create shortcut</strong> ব্যবহার করুন — এটিও সরাসরি Chrome-এ লগইন ও সমস্ত OLT ডেটাসহ কাজ করবে।
                  </li>
                </ol>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[#1B154A] border border-[#312774] p-4 space-y-2.5 text-xs text-[#D8D3F4] leading-relaxed">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">কোনো Camera/Mic পারমিশন প্রয়োজন নেই:</span>{' '}
                  এই অ্যাপের ম্যানিফেস্ট ও সেটিংস থেকে ক্যামেরা/মাইক্রোফোন রিকোয়েস্ট সম্পূর্ণ বন্ধ করা হয়েছে। কেবল{' '}
                  <strong>Site Storage (ক্যাশ/লগইন সংরক্ষণ)</strong> এবং <strong>Service Worker</strong> অনুমতি চালু থাকলেই যথেষ্ট।
                </div>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">Chrome Manifest অনুমোদন শর্ত:</span>{' '}
                  Chrome WebAPK ইনস্টল করার জন্য <code className="text-cyan-300">display: standalone</code>,{' '}
                  <code className="text-cyan-300">id: &quot;/&quot;</code>, অ্যাক্টিভ Service Worker এবং ১৯২x১৯২ + ৫১২x৫১২ PNG আইকন একই ডোমেইন থেকে লোড হওয়া বাধ্যতামূলক — যা বর্তমানে{' '}
                  <strong>{manifestStatus === 'valid' ? 'সঠিকভাবে কনফিগার করা আছে' : 'যাচাই চলছে'}</strong>।
                </div>
              </div>
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">পুনরায় খুললে কাজ না করার সমাধান:</span>{' '}
                  Chrome-এ <strong>Settings → Site settings → Background sync</strong> এবং <strong>Cookies / On-device site data</strong> Allow রাখুন, এবং <em>Incognito/Guest</em> মোডে ইনস্টল করবেন না।
                </div>
              </div>
            </div>
          )}

          {/* Footer Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#28205D]">
            <button
              type="button"
              onClick={() => void resetPwaAndReload()}
              disabled={resettingCache}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600/25 hover:bg-rose-600/40 border border-rose-400/45 text-rose-100 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              <Wrench className={`w-3.5 h-3.5 ${resettingCache ? 'animate-spin' : ''}`} />
              <span>{resettingCache ? 'Resetting Cache...' : 'Reset App Cache & SW'}</span>
            </button>

            <button
              type="button"
              onClick={() => void recheckDiagnostics()}
              disabled={isRechecking}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#231B59] hover:bg-[#2F2576] border border-[#3E3394] text-slate-200 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRechecking ? 'animate-spin' : ''}`} />
              <span>Refresh Manifest &amp; SW</span>
            </button>

            {updateAvailable && (
              <button
                type="button"
                onClick={() => void applyAppUpdate()}
                disabled={updatingApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${updatingApp ? 'animate-spin' : ''}`} />
                <span>Apply Update</span>
              </button>
            )}

            {isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Retry Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={closeHelperModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
            >
              <span>বুঝেছি / Close</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const {
    isInstallable,
    isInstalled,
    updateAvailable,
    updatingApp,
    hasDetectedIssue,
    install,
    openHelperModal,
    applyAppUpdate,
  } = usePWAInstall();

  if (updatingApp) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 text-xs font-medium whitespace-nowrap shrink-0">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Updating App...</span>
      </span>
    );
  }

  if (updateAvailable && variant === 'compact') {
    return (
      <button
        type="button"
        onClick={() => void applyAppUpdate()}
        title="New app update ready — click to reload safely"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>Update Ready</span>
      </button>
    );
  }

  if (variant === 'card') {
    return (
      <div className="rounded-lg bg-[#181242] border border-emerald-500/35 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
            <Smartphone className="w-4.5 h-4.5 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white flex items-center gap-2">
              <span>Install as Standalone Mobile / Desktop App (Auto-Update Enabled)</span>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Installed
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#9E97C8] mt-0.5 leading-relaxed">
              Play Store অ্যাপের মতো হোম স্ক্রিনে ইনস্টল করলে ব্রাউজার বার ছাড়াই অ্যাপ চলবে এবং এখানে যেকোনো আপডেট করলে অটো-আপডেট হয়ে যাবে।
            </p>
          </div>
        </div>

        {!isInstalled && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isInstallable ? 'Install App Now' : 'Install App Guide'}</span>
            </button>
            <button
              type="button"
              onClick={() => triggerOpenPlayStoreModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#01875F] hover:bg-[#029D6F] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Store className="w-3.5 h-3.5" />
              <span>Play Store Link</span>
            </button>
            <button
              type="button"
              onClick={() => openHelperModal()}
              title="Open PWA Install Troubleshooter"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                hasDetectedIssue
                  ? 'bg-amber-500/20 border-amber-400/55 text-amber-200 hover:bg-amber-500/30'
                  : 'bg-[#221A56] border-[#3B3085] text-[#C4BEE8] hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Troubleshoot</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // Hide compact header button once already running inside installed standalone app
  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <div className="inline-flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => void install()}
          title="Install OLT Manager as a standalone Auto-Updating App"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Install App</span>
        </button>
        {hasDetectedIssue && (
          <button
            type="button"
            onClick={() => openHelperModal()}
            title="Install Issue? Open Chrome PWA Troubleshooter"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 text-amber-200 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  // Always offer an Install Help / Fix trigger when not yet installed in browser/iframe
  return (
    <button
      type="button"
      onClick={() => openHelperModal()}
      title="Install App / Troubleshoot Chrome PWA Installation"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition ${
        hasDetectedIssue
          ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/55 text-amber-200'
          : 'bg-[#251E5D] hover:bg-[#31287A] border-[#3E3394] text-emerald-200'
      }`}
    >
      {hasDetectedIssue ? (
        <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
      ) : (
        <Download className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">{hasDetectedIssue ? 'Install Help' : 'Install App'}</span>
    </button>
  );
};
