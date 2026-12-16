import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  RefreshCw,
  RotateCcw,
  Server,
  Upload,
  X,
} from 'lucide-react';
import { OltSystemInfo, OnuDevice } from '../types/olt';
import { buildOltCsvTemplate, parseOltBulkText } from '../utils/oltBulkParser';
import { getPonTechTextClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';

interface OltBulkSyncModalProps {
  oltPortalUrl: string;
  currentOnus: OnuDevice[];
  onApplySyncedOnus: (
    nextOnus: OnuDevice[],
    mode: 'replace' | 'merge',
    sysPatch?: Partial<OltSystemInfo>
  ) => void;
  onResetDefaultOnus: () => void;
  onClose: () => void;
}

export const OltBulkSyncModal: React.FC<OltBulkSyncModalProps> = ({
  oltPortalUrl,
  currentOnus,
  onApplySyncedOnus,
  onResetDefaultOnus,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'paste' | 'live'>('paste');
  const [rawText, setRawText] = useState('');
  const [syncMode, setSyncMode] = useState<'replace' | 'merge'>('replace');

  // Live OLT auto-sync state (one-shot in memory only, never persisted)
  const [oltUser, setOltUser] = useState('');
  const [oltPass, setOltPass] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    ok: boolean;
    message: string;
    sysPatch?: Partial<OltSystemInfo>;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsePreview = useMemo(() => parseOltBulkText(rawText), [rawText]);

  const ponCounts = useMemo(() => {
    const counts: Record<string, number> = { PON1: 0, PON2: 0, PON3: 0, PON4: 0 };
    let epon = 0;
    let gpon = 0;
    let xpon = 0;
    for (const o of parsePreview.onus) {
      counts[o.ponPortId] = (counts[o.ponPortId] || 0) + 1;
      const tech = resolveOnuPonTechnology(o);
      if (tech === 'GPON') gpon++;
      else if (tech === 'XPON') xpon++;
      else epon++;
    }
    return { counts, epon, gpon, xpon };
  }, [parsePreview]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadTemplateCsv = () => {
    const csv = buildOltCsvTemplate(currentOnus);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cdata_olt_onus_${currentOnus.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLiveSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncing(true);
    setSyncFeedback(null);
    try {
      const resp = await fetch('/api/olt/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: oltPortalUrl,
          username: oltUser || undefined,
          password: oltPass || undefined,
        }),
      });
      const data = await resp.json();
      setOltPass('');
      if (data.rawText && typeof data.rawText === 'string' && data.rawText.trim()) {
        setRawText(data.rawText);
        setSyncFeedback({
          ok: Boolean(data.ok),
          message: data.message || 'OLT data fetched.',
          sysPatch: data.sysInfoPatch,
        });
      } else {
        setSyncFeedback({
          ok: false,
          message:
            data.message ||
            'সরাসরি CGI টেবিল পাওয়া যায়নি। Live OLT থেকে কপি করে "Paste / Upload CSV" ট্যাবে দিন।',
          sysPatch: data.sysInfoPatch,
        });
      }
    } catch {
      setOltPass('');
      setSyncFeedback({
        ok: false,
        message: 'OLT Sync সার্ভারে সংযোগ করা যায়নি।',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirmImport = () => {
    if (parsePreview.onus.length === 0) return;
    onApplySyncedOnus(parsePreview.onus, syncMode, syncFeedback?.sysPatch);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm sm:text-base font-semibold text-white">
                সকল ২৩০+ লাইন / ONU Sync ও Bulk Import
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              আপনার বাস্তব OLT ({oltPortalUrl}) থেকে ১০০% সকল লাইন (PON1–PON4), MAC, পাওয়ার ও ক্যাবল দৈর্ঘ্য ড্যাশবোর্ডে যুক্ত করুন
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2A2161] pb-3">
          <div className="flex items-center gap-1.5 bg-[#110C2E] p-1 rounded-lg border border-[#2B2261] text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === 'paste'
                  ? 'bg-violet-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste OLT Table / Upload CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === 'live'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Live OLT Auto-Sync</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={handleDownloadTemplateCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#231C5A] hover:bg-[#2F2675] text-cyan-300 border border-[#3E3394] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Current ({currentOnus.length}) CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onResetDefaultOnus();
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#231C5A] hover:bg-[#2F2675] text-slate-300 border border-[#3E3394] cursor-pointer"
              title="Reset to built-in 236-ONU dataset"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Default 236</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {activeTab === 'live' && (
            <form
              onSubmit={handleLiveSync}
              className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3"
            >
              <div className="text-slate-200 leading-relaxed">
                <strong>Direct OLT Sync:</strong> আপনি যদি ইতিমধ্যেই{' '}
                <span className="text-cyan-300 font-semibold">Live OLT</span> ট্যাবে লগইন করে থাকেন, তবে
                পাসওয়ার্ড ছাড়াই নিচে Sync চাপুন। অথবা এককালীন OLT Username/Password দিয়ে সরাসরি{' '}
                <span className="font-mono text-emerald-300">{oltPortalUrl}</span> থেকে ২৩০+ ONU
                পড়ার চেষ্টা করুন (পাসওয়ার্ড কোথাও সংরক্ষণ করা হয় না)।
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={oltUser}
                  onChange={(e) => setOltUser(e.target.value)}
                  placeholder="OLT Username (optional if logged in)"
                  className="rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#7870A6]"
                />
                <input
                  type="password"
                  value={oltPass}
                  onChange={(e) => setOltPass(e.target.value)}
                  placeholder="OLT Password (optional)"
                  className="rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#7870A6]"
                />
                <button
                  type="submit"
                  disabled={syncing}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Syncing OLT...' : 'Fetch Live ONUs'}</span>
                </button>
              </div>

              {syncFeedback && (
                <div
                  className={`rounded-lg border px-3 py-2.5 flex items-start gap-2 ${
                    syncFeedback.ok
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  }`}
                >
                  {syncFeedback.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div>{syncFeedback.message}</div>
                </div>
              )}
            </form>
          )}

          {/* Paste / File Upload Box */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[#C4BEE8]">
                <span className="font-semibold text-white">সহজ উপায়:</span> আপনার OLT পেজের{' '}
                <span className="text-cyan-300">ONU List / Optical Info</span> টেবিল সিলেক্ট করে Copy
                করুন এবং নিচে Paste করুন (অথবা CSV/TXT ফাইল আপলোড করুন)।
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,.tsv,.json,.html"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white border border-[#3E3394] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Upload CSV / TXT File</span>
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`উদাহরণ (যেকোনো ফরম্যাট কাজ করবে):\nPON1, 1, Sadar-Harun, E0:67:B3:12:01:A4, Online, -17.42 dBm, 840 m\n0/0/2:15  Poranganj-Akash  A4:2B:8C:55:19:03  Online  -20.64dBm  3150m\nঅথবা সরাসরি C-Data OLT ওয়েব টেবিল কপি করে এখানে পেস্ট করুন...`}
              className="w-full rounded-xl bg-[#110C2E] border border-[#342B75] p-3 font-mono text-[11.5px] text-white placeholder:text-[#6B6399] focus:outline-none focus:border-cyan-400"
            />
          </div>

          {/* Parse Preview */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>
                  সনাক্তকৃত মোট ONU:{' '}
                  <span className="font-mono text-cyan-300">{parsePreview.onus.length}</span>
                </span>
                {parsePreview.formatDetected !== 'empty' && (
                  <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 font-mono text-[10px]">
                    {parsePreview.formatDetected.toUpperCase()}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#B5AFDA] tabular-nums">
                <span>PON1: {ponCounts.counts.PON1}</span>
                <span>· PON2: {ponCounts.counts.PON2}</span>
                <span>· PON3: {ponCounts.counts.PON3}</span>
                <span>· PON4: {ponCounts.counts.PON4}</span>
                <span className="text-[#493E94]">|</span>
                <span className="text-emerald-300">EPON: {ponCounts.epon}</span>
                <span className="text-cyan-300">· GPON: {ponCounts.gpon}</span>
                <span className="text-violet-300">· XPON: {ponCounts.xpon}</span>
              </div>
            </div>

            {parsePreview.warnings.length > 0 && rawText.trim().length > 0 && (
              <div className="text-amber-300 text-[11px]">{parsePreview.warnings[0]}</div>
            )}

            {parsePreview.onus.length > 0 && (
              <div className="max-h-36 overflow-y-auto border-t border-[#251E58] pt-2 space-y-1 font-mono text-[11px]">
                {parsePreview.onus.slice(0, 6).map((o) => {
                  const tech = resolveOnuPonTechnology(o);
                  return (
                    <div key={o.id} className="flex items-center justify-between text-slate-300">
                      <span>
                        {o.ponPortId}/{o.onuIndex} ·{' '}
                        <span className={getPonTechTextClass(tech)}>{tech}</span> · {o.name} ({o.mac})
                      </span>
                      <span className="text-cyan-300">
                        {o.status} · {o.rxPowerDbm ?? '--'} dBm · {Math.round(o.distanceKm * 1000)}m
                      </span>
                    </div>
                  );
                })}
                {parsePreview.onus.length > 6 && (
                  <div className="text-[#8D85BA]">
                    ... এবং আরও {parsePreview.onus.length - 6}টি ONU প্রস্তুত আছে
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#140E38] border-t border-[#2D2468] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 text-[#C4BEE8]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="syncMode"
                checked={syncMode === 'replace'}
                onChange={() => setSyncMode('replace')}
              />
              <span>Replace All ({parsePreview.onus.length} ONUs)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="syncMode"
                checked={syncMode === 'merge'}
                onChange={() => setSyncMode('merge')}
              />
              <span>Merge by MAC</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={parsePreview.onus.length === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Apply {parsePreview.onus.length} ONUs to Dashboard</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
