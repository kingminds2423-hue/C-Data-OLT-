import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  Link2,
  Pin,
  RefreshCw,
  Server,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  AutoSyncConfig,
  BillingPortalSummary,
  CustomerProfile,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import { buildOltCsvTemplate, parseOltBulkText } from '../utils/oltBulkParser';
import {
  autoLinkCustomersWithOnus,
  buildBillingCsvTemplate,
  parseBillingCustomersText,
} from '../utils/billingBulkParser';
import { downloadExcelWorkbook, readSpreadsheetFile } from '../utils/spreadsheetReader';
import { postJsonWithRetry } from '../utils/safeApiFetch';
import { SnmpTelnetMergedPanel } from './SnmpTelnetMergedPanel';

interface UnifiedOltBillingSyncModalProps {
  oltPortalUrl: string;
  primaryCustomerUrl: string;
  currentOnus: OnuDevice[];
  currentCustomers: CustomerProfile[];
  isDemoDataset?: boolean;
  autoSyncConfig?: AutoSyncConfig;
  onUpdateAutoSyncConfig?: (cfg: AutoSyncConfig) => void;
  onRequestClearAllData?: () => void;
  onApplyUnifiedSync: (payload: {
    onus?: OnuDevice[];
    customers?: CustomerProfile[];
    billingSummary?: BillingPortalSummary | null;
    mode: 'merge' | 'replace';
    sysPatch?: Partial<OltSystemInfo>;
    portUpdates?: Array<Partial<OltPort> & { id: string }>;
  }) => void;
  onClose: () => void;
}

export const UnifiedOltBillingSyncModal: React.FC<UnifiedOltBillingSyncModalProps> = ({
  oltPortalUrl,
  primaryCustomerUrl,
  currentOnus,
  currentCustomers,
  isDemoDataset = false,
  autoSyncConfig,
  onUpdateAutoSyncConfig,
  onRequestClearAllData,
  onApplyUnifiedSync,
  onClose,
}) => {
  // Primary OLT side
  const [oltUrlInput, setOltUrlInput] = useState(autoSyncConfig?.oltUrl || oltPortalUrl);
  const [oltUser, setOltUser] = useState(autoSyncConfig?.oltUsername || '');
  const [oltPass, setOltPass] = useState(autoSyncConfig?.oltPassword || '');
  // Secondary OLT-2 (e.g. 103.148.72.28)
  const [secondaryOltUrlInput, setSecondaryOltUrlInput] = useState(
    autoSyncConfig?.secondaryOltUrl ?? 'http://103.148.72.28/cgi/login.php'
  );
  const [secondaryOltUser, setSecondaryOltUser] = useState(
    autoSyncConfig?.secondaryOltUsername || ''
  );
  const [secondaryOltPass, setSecondaryOltPass] = useState(
    autoSyncConfig?.secondaryOltPassword || ''
  );
  const [oltRawText, setOltRawText] = useState('');
  const [oltStatus, setOltStatus] = useState<{
    ok: boolean;
    message: string;
    sysPatch?: Partial<OltSystemInfo>;
    portUpdates?: Array<Partial<OltPort> & { id: string }>;
    cloudBlocked?: boolean;
  } | null>(null);
  const [secondaryOltStatus, setSecondaryOltStatus] = useState<{
    ok: boolean;
    message: string;
    cloudBlocked?: boolean;
  } | null>(null);

  // Billing Web App side
  const [billingUrlInput, setBillingUrlInput] = useState(
    autoSyncConfig?.billingUrl || primaryCustomerUrl
  );
  const [billingUser, setBillingUser] = useState(autoSyncConfig?.billingUsername || '');
  const [billingPass, setBillingPass] = useState(autoSyncConfig?.billingPassword || '');
  const [billingRawText, setBillingRawText] = useState('');
  const [liveBillingSummary, setLiveBillingSummary] = useState<BillingPortalSummary | null>(null);
  const [billingStatus, setBillingStatus] = useState<{
    ok: boolean;
    message: string;
    pagesFetched?: number;
  } | null>(null);

  const [autoSyncEnabled, setAutoSyncEnabled] = useState(Boolean(autoSyncConfig?.enabled));
  const [fixedPermanent, setFixedPermanent] = useState(Boolean(autoSyncConfig?.fixedPermanent));
  const [autoSyncIntervalSec, setAutoSyncIntervalSec] = useState(
    autoSyncConfig?.intervalSec || 60
  );
  const [fixedSavedNotice, setFixedSavedNotice] = useState<string | null>(null);

  const [syncingBoth, setSyncingBoth] = useState(false);
  const [syncMode, setSyncMode] = useState<'merge' | 'replace'>(
    isDemoDataset ? 'replace' : 'merge'
  );
  const [excelImportNote, setExcelImportNote] = useState<string | null>(null);
  const [extractorCopied, setExtractorCopied] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const combinedExcelRef = useRef<HTMLInputElement | null>(null);
  const oltFileRef = useRef<HTMLInputElement | null>(null);
  const billingFileRef = useRef<HTMLInputElement | null>(null);
  const oltTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const oltParsed = useMemo(() => parseOltBulkText(oltRawText), [oltRawText]);
  const billingParsed = useMemo(
    () => parseBillingCustomersText(billingRawText, billingUrlInput),
    [billingRawText, billingUrlInput]
  );

  // Preview unified merge against newly parsed ONUs (across multiple OLTs), billing-embedded ONUs, or existing dashboard ONUs
  const combinedParsedOnus = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of oltParsed.onus) {
      map.set(`${o.oltHost || 'primary'}::${o.mac.toUpperCase()}`, o);
    }
    for (const o of billingParsed.extractedOnus || []) {
      const key = `${o.oltHost || 'primary'}::${o.mac.toUpperCase()}`;
      const hasAnyMacMatch = Array.from(map.values()).some(
        (existing) => existing.mac.toUpperCase() === o.mac.toUpperCase()
      );
      if (!hasAnyMacMatch && !map.has(key)) {
        map.set(key, o);
      }
    }
    return Array.from(map.values());
  }, [oltParsed.onus, billingParsed.extractedOnus]);

  const effectiveOnusForLink = useMemo(
    () => (combinedParsedOnus.length > 0 ? combinedParsedOnus : currentOnus),
    [combinedParsedOnus, currentOnus]
  );

  const linkPreview = useMemo(() => {
    if (billingParsed.rows.length === 0) return { customers: [], linkedCount: 0 };
    return autoLinkCustomersWithOnus(billingParsed.rows, effectiveOnusForLink, currentCustomers);
  }, [billingParsed.rows, effectiveOnusForLink, currentCustomers]);

  const persistAutoSync = (
    enabledVal: boolean,
    intervalVal: number,
    fixedVal: boolean = fixedPermanent,
    overrideBillingUrl?: string
  ) => {
    if (!onUpdateAutoSyncConfig) return;
    onUpdateAutoSyncConfig({
      enabled: enabledVal,
      fixedPermanent: fixedVal,
      intervalSec: intervalVal,
      oltUrl: oltUrlInput.trim(),
      oltUsername: oltUser.trim(),
      oltPassword: oltPass,
      secondaryOltUrl: secondaryOltUrlInput.trim(),
      secondaryOltUsername: secondaryOltUser.trim(),
      secondaryOltPassword: secondaryOltPass,
      billingUrl: (overrideBillingUrl || billingUrlInput).trim(),
      billingUsername: billingUser.trim(),
      billingPassword: billingPass,
      lastSyncedAt: autoSyncConfig?.lastSyncedAt,
      lastError: autoSyncConfig?.lastError,
      lastOltStatus: autoSyncConfig?.lastOltStatus,
      lastSecondaryOltStatus: autoSyncConfig?.lastSecondaryOltStatus,
      lastBillingStatus: autoSyncConfig?.lastBillingStatus,
      lastOltMessage: autoSyncConfig?.lastOltMessage,
      lastSecondaryOltMessage: autoSyncConfig?.lastSecondaryOltMessage,
      lastBillingMessage: autoSyncConfig?.lastBillingMessage,
    });
  };

  const handleFixPermanentlyAndSync = async () => {
    setFixedPermanent(true);
    setAutoSyncEnabled(true);
    const chosenSec = autoSyncIntervalSec || 60;
    persistAutoSync(true, chosenSec, true);
    setFixedSavedNotice(
      `স্থায়ীভাবে Fix হয়েছে! এখন থেকে প্রতি ${chosenSec} সেকেন্ড (১ মিনিট) পরপর অটো-লগইন ও Auto-Sync চলবে।`
    );
    await runLiveDualSync(true, chosenSec, true);
  };

  const runLiveDualSync = async (
    enabledVal: boolean = autoSyncEnabled,
    intervalVal: number = autoSyncIntervalSec,
    fixedVal: boolean = fixedPermanent
  ) => {
    setSyncingBoth(true);
    setOltStatus(null);
    setSecondaryOltStatus(null);
    setBillingStatus(null);
    persistAutoSync(enabledVal, intervalVal, fixedVal);

    const hasSecondaryOlt = secondaryOltUrlInput.trim().length > 0;

    try {
      const [oltResp, olt2Resp, billingResp] = await Promise.all([
        postJsonWithRetry<{
          ok?: boolean;
          rawText?: string;
          message?: string;
          cloudUnreachable?: boolean;
          timedOut?: boolean;
          sysInfoPatch?: Record<string, number | string>;
          portUpdates?: Array<Partial<OltPort> & { id: string }>;
        }>(
          '/api/olt/sync',
          {
            url: oltUrlInput.trim(),
            username: oltUser.trim() || undefined,
            password: oltPass || undefined,
            oltSlot: 'primary',
          },
          'OLT-1 সার্ভারে সংযোগ করা যায়নি।'
        ),

        hasSecondaryOlt
          ? postJsonWithRetry<{
              ok?: boolean;
              rawText?: string;
              message?: string;
              cloudUnreachable?: boolean;
              timedOut?: boolean;
              sysInfoPatch?: Record<string, number | string>;
            }>(
              '/api/olt/sync',
              {
                url: secondaryOltUrlInput.trim(),
                username: (secondaryOltUser || oltUser).trim() || undefined,
                password: secondaryOltPass || oltPass || undefined,
                oltSlot: 'secondary',
              },
              'OLT-2 (103.148.72.28) সার্ভারে সংযোগ করা যায়নি।'
            )
          : Promise.resolve(null),

        postJsonWithRetry<{
          ok?: boolean;
          rawText?: string;
          message?: string;
          sessionUrl?: string;
          pagesFetched?: number;
          loggedIn?: boolean;
          billingSummary?: BillingPortalSummary;
        }>(
          '/api/billing/sync',
          {
            url: billingUrlInput.trim(),
            username: billingUser.trim() || undefined,
            password: billingPass || undefined,
          },
          'Billing ওয়েব অ্যাপে সংযোগ করা যায়নি।'
        ),
      ]);

      const olt1Csv =
        oltResp.rawText && typeof oltResp.rawText === 'string' ? oltResp.rawText.trim() : '';
      const olt2Csv =
        olt2Resp?.rawText && typeof olt2Resp.rawText === 'string' ? olt2Resp.rawText.trim() : '';

      if (olt1Csv && olt2Csv) {
        const olt2Lines = olt2Csv.split(/\r?\n/);
        const olt2Body = olt2Lines.length > 1 ? olt2Lines.slice(1).join('\n') : olt2Csv;
        setOltRawText(`${olt1Csv}\n${olt2Body}`);
      } else if (olt1Csv) {
        setOltRawText(olt1Csv);
      } else if (olt2Csv) {
        setOltRawText(olt2Csv);
      }

      const msgStr = String(oltResp.message || 'OLT-1 sync completed.');
      const isCloudBlocked = Boolean(
        !oltResp.ok &&
          (oltResp.cloudUnreachable ||
            oltResp.timedOut ||
            /timed out|firewall|unreachable|সংযোগ করা যায়নি|ব্লক/i.test(msgStr))
      );
      setOltStatus({
        ok: Boolean(oltResp.ok),
        message: msgStr,
        sysPatch: oltResp.sysInfoPatch,
        portUpdates: Array.isArray(oltResp.portUpdates) ? oltResp.portUpdates : undefined,
        cloudBlocked: isCloudBlocked,
      });

      if (olt2Resp) {
        const msg2 = String(olt2Resp.message || 'OLT-2 sync completed.');
        const blocked2 = Boolean(
          !olt2Resp.ok &&
            (olt2Resp.cloudUnreachable ||
              olt2Resp.timedOut ||
              /timed out|firewall|unreachable|সংযোগ করা যায়নি|ব্লক/i.test(msg2))
        );
        setSecondaryOltStatus({
          ok: Boolean(olt2Resp.ok),
          message: msg2,
          cloudBlocked: blocked2,
        });
      }

      if (billingResp.billingSummary) {
        setLiveBillingSummary(billingResp.billingSummary);
      }
      if (billingResp.sessionUrl && typeof billingResp.sessionUrl === 'string') {
        setBillingUrlInput(billingResp.sessionUrl);
        if (fixedVal || enabledVal) {
          persistAutoSync(enabledVal, intervalVal, fixedVal, billingResp.sessionUrl);
        }
      }
      if (
        billingResp.rawText &&
        typeof billingResp.rawText === 'string' &&
        billingResp.rawText.trim()
      ) {
        setBillingRawText(billingResp.rawText);
      }
      const pagesNote =
        typeof billingResp.pagesFetched === 'number' && billingResp.pagesFetched > 0
          ? ` (${billingResp.pagesFetched}টি পেজ স্ক্যান হয়েছে)`
          : '';
      setBillingStatus({
        ok: Boolean(billingResp.ok),
        message: `${billingResp.message || 'Billing sync completed.'}${pagesNote}`,
        pagesFetched: billingResp.pagesFetched,
      });
    } finally {
      setSyncingBoth(false);
    }
  };

  const handleSyncBothLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await runLiveDualSync();
  };

  const handleUploadSpreadsheet = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'both' | 'olt' | 'billing'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await readSpreadsheetFile(file);
      let nextOlt = oltRawText;
      let nextBill = billingRawText;
      if (target === 'olt') {
        nextOlt = parsed.oltText || parsed.combinedText;
        setOltRawText(nextOlt);
      } else if (target === 'billing') {
        nextBill = parsed.billingText || parsed.combinedText;
        setBillingRawText(nextBill);
      } else {
        nextOlt = parsed.oltText;
        nextBill = parsed.billingText;
        setOltRawText(nextOlt);
        setBillingRawText(nextBill);
      }
      const detectedOnus = nextOlt.trim() ? parseOltBulkText(nextOlt).onus.length : 0;
      const detectedCusts = nextBill.trim()
        ? parseBillingCustomersText(nextBill, billingUrlInput).rows.length
        : 0;
      setExcelImportNote(
        `এক্সেল লোড হয়েছে (${parsed.fileName}, ${parsed.sheetCount} শিট): ${detectedOnus}টি ONU ও ${detectedCusts} জন কাস্টমার শনাক্ত হয়েছে। নিচের সবুজ "Apply" বাটনে চাপ দিন।`
      );
    } catch {
      setExcelImportNote(
        `ফাইলটি পড়া যায়নি (${file.name})। দয়া করে .xlsx, .xls অথবা .csv ফাইল দিন।`
      );
    }
  };

  const downloadCsv = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyCDataExtractor = async () => {
    const snippet = `(async()=>{const m=new Map(),g=u=>fetch(u,{credentials:'include'}).then(r=>r.text()).catch(()=>'');const h=await g('/cgi/home.php');const e=[...h.matchAll(/doSubmit\\([^,]+,["']pon["'],["']index["'],["'](1\\.0\\.\\d+)["']/gi)].map(x=>x[1]);const ps=e.length>=4?e.slice(0,4):['1.0.7','1.0.8','1.0.9','1.0.10'];for(let i=0;i<4;i++){const p='PON'+(i+1),t=await g('/cgi/home.php?isajax=1&runtab=1&fun=pon&page=pononuInfoTable&entryid='+ps[i]);for(const tr of t.matchAll(/<tr\\b[^>]*>([\\s\\S]*?)<\\/tr>/gi)){const id=tr[1].match(/id=["']?(\\d+)_onumac/i)?.[1],mc=tr[1].match(/([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}/)?.[0]?.toUpperCase();if(!id||!mc)continue;const td=[...tr[1].matchAll(/<td\\b[^>]*>([\\s\\S]*?)<\\/td>/gi)].map(d=>d[1].replace(/<[^>]+>/g,' ').trim());m.set(id,{ponPortId:p,onuIndex:parseInt(td[1]||1,10)||1,name:p+'-ONU-'+(td[1]||1),mac:mc,status:/\\bup\\b|online/i.test(td[4]||'')?'Online':'Offline',offlineReason:td[5]&&td[5]!=='...'?td[5]:'',model:td[6]||'FD-ONU'});}}for(let i=0;i<4;i++){const o=await g('/cgi/home.php?isajax=1&runtab=1&fun=pon&page=pononuOpticalParameterTable&entryid='+ps[i]+'&pageSize=128');for(const tr of o.matchAll(/<tr\\b[^>]*>([\\s\\S]*?)<\\/tr>/gi)){const id=tr[1].match(/doSubmit\\([^)]*['"](\\d+)['"]\\s*\\)/i)?.[1];if(!id||!m.has(id))continue;const td=[...tr[1].matchAll(/<td\\b[^>]*>([\\s\\S]*?)<\\/td>/gi)].map(d=>parseFloat(d[1].replace(/<[^>]+>/g,'')));const x=m.get(id);if(td[1]<5&&td[1]>-45&&td[1]!==0)x.rxPowerDbm=td[1];if(td[2]>-10&&td[2]<15&&td[2]!==0)x.txPowerDbm=td[2];if(td[5]>-10&&td[5]<110)x.temperatureC=td[5];}}const out=JSON.stringify([...m.values()]);try{await navigator.clipboard.writeText(out);alert('Copied '+m.size+' ONUs! Now paste in OLT Manager.');}catch{prompt('Copy JSON:',out);}})();`;
    try {
      await navigator.clipboard.writeText(snippet);
      setExtractorCopied(true);
      setTimeout(() => setExtractorCopied(false), 3000);
    } catch {
      setPasteNotice('স্ক্রিপ্ট অটো-কপি হয়নি; আপনার ব্রাউজার থেকে OLT টেবিল কপি করে নিচের বক্সে পেস্ট করুন।');
    }
  };

  const handlePasteFromClipboard = async () => {
    setPasteNotice(null);
    try {
      const txt = await navigator.clipboard.readText();
      if (txt && txt.trim()) {
        setOltRawText(txt);
        const count = parseOltBulkText(txt).onus.length;
        setPasteNotice(
          count > 0
            ? `ক্লিপবোর্ড থেকে ${count}টি ONU লোড হয়েছে! নিচের সবুজ Apply বাটনে চাপ দিন।`
            : 'ক্লিপবোর্ডের লেখাটি বক্সে বসানো হয়েছে (বৈধ MAC পাওয়া যায়নি)।'
        );
        oltTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    } catch {
      // fallback to manual paste focus
    }
    oltTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    oltTextareaRef.current?.focus();
    setPasteNotice('নিচের বক্সে চাপ দিয়ে ধরে Paste করুন অথবা Excel/HTML ফাইল আপলোড করুন।');
  };

  const canApply = combinedParsedOnus.length > 0 || linkPreview.customers.length > 0;

  const handleApplyUnified = () => {
    if (!canApply) return;
    onApplyUnifiedSync({
      onus: combinedParsedOnus.length > 0 ? combinedParsedOnus : undefined,
      customers: linkPreview.customers.length > 0 ? linkPreview.customers : undefined,
      billingSummary: liveBillingSummary,
      mode: syncMode,
      sysPatch: oltStatus?.sysPatch,
      portUpdates: oltStatus?.portUpdates,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm sm:text-base font-semibold text-white">
                Unified OLT + Billing Web App Sync (একসাথে OLT ও বিলিং তথ্য যুক্ত করুন)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              সরাসরি আপনার OLT ({oltPortalUrl}) এবং Billing Web App (admin.bhola.net) থেকে ডেটা এনে MAC/SN/CID অনুযায়ী অটো-লিংক করে একসাথে দেখায়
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Dual Live Fetch Bar */}
          <form
            onSubmit={handleSyncBothLive}
            className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                  <span>১. সরাসরি লাইভ সংযোগ ও সিঙ্ক (OLT + Billing একসাথে)</span>
                  {fixedPermanent && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-mono text-[10.5px]">
                      Permanent Fixed · {autoSyncIntervalSec}s Auto-Sync
                    </span>
                  )}
                </div>
                {fixedSavedNotice && (
                  <div className="text-[11px] text-emerald-300 font-medium">{fixedSavedNotice}</div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onUpdateAutoSyncConfig && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-cyan-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoSyncEnabled}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setAutoSyncEnabled(next);
                          persistAutoSync(next, autoSyncIntervalSec);
                        }}
                        className="accent-cyan-400"
                      />
                      <span>Auto-Sync</span>
                    </label>
                    <select
                      value={autoSyncIntervalSec}
                      onChange={(e) => {
                        const sec = Number(e.target.value);
                        setAutoSyncIntervalSec(sec);
                        persistAutoSync(autoSyncEnabled, sec);
                      }}
                      className="rounded bg-[#110C2E] border border-[#342B75] px-1.5 py-0.5 font-mono text-[11px] text-white"
                    >
                      <option value={30}>30s</option>
                      <option value={60}>60s (1m)</option>
                      <option value={120}>2m</option>
                      <option value={300}>5m</option>
                    </select>
                  </div>
                )}
                {onUpdateAutoSyncConfig && (
                  <button
                    type="button"
                    disabled={syncingBoth}
                    onClick={handleFixPermanentlyAndSync}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white font-semibold cursor-pointer"
                    title="OLT ও Billing পাসওয়ার্ড/লিংক স্থায়ীভাবে সেভ করে প্রতি ১ মিনিট পরপর Auto-Sync চালু করুন"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    <span>স্থায়ীভাবে Fix + ১মিনিট Auto-Sync</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={syncingBoth}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-55 text-white font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingBoth ? 'animate-spin' : ''}`} />
                  <span>
                    {syncingBoth ? 'Syncing OLT & Billing...' : 'একসাথে OLT ও Billing Sync করুন'}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left: Physical OLT Box */}
              <div className="rounded-xl bg-[#181242] border border-[#2E2569] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                    <Server className="w-3.5 h-3.5" />
                    <span>OLT Server (C-DATA FD1204S-B0)</span>
                  </span>
                  <a
                    href={oltUrlInput}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open OLT</span>
                  </a>
                </div>
                <input
                  type="text"
                  value={oltUrlInput}
                  onChange={(e) => setOltUrlInput(e.target.value)}
                  placeholder="http://103.158.206.4:6560/cgi/login.php"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 font-mono text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={oltUser}
                    onChange={(e) => setOltUser(e.target.value)}
                    placeholder="OLT Username (optional)"
                    className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
                  />
                  <input
                    type="password"
                    value={oltPass}
                    onChange={(e) => setOltPass(e.target.value)}
                    placeholder="OLT Password (optional)"
                    className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
                  />
                </div>
                  <div className="space-y-2 pt-2 border-t border-[#2E2569]/70">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                        <Server className="w-3 h-3" />
                        <span>Secondary OLT-2 (103.148.72.28)</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSecondaryOltUrlInput('http://103.148.72.28/cgi/login.php')
                          }
                          className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[10px] font-mono text-cyan-200 cursor-pointer"
                        >
                          103.148.72.28
                        </button>
                        {secondaryOltUrlInput.trim() && (
                          <a
                            href={
                              secondaryOltUrlInput.startsWith('http')
                                ? secondaryOltUrlInput
                                : `http://${secondaryOltUrlInput}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10.5px] text-cyan-300 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open OLT-2</span>
                          </a>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={secondaryOltUrlInput}
                      onChange={(e) => setSecondaryOltUrlInput(e.target.value)}
                      placeholder="http://103.148.72.28/cgi/login.php (leave blank to disable)"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 font-mono text-white text-[11px]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={secondaryOltUser}
                        onChange={(e) => setSecondaryOltUser(e.target.value)}
                        placeholder="OLT-2 User (or same as OLT-1)"
                        className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6] text-[11px]"
                      />
                      <input
                        type="password"
                        value={secondaryOltPass}
                        onChange={(e) => setSecondaryOltPass(e.target.value)}
                        placeholder="OLT-2 Pass (or same as OLT-1)"
                        className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6] text-[11px]"
                      />
                    </div>
                    {secondaryOltStatus && (
                      <div
                        className={`rounded-lg border px-2.5 py-1.5 flex items-start gap-1.5 text-[11px] ${
                          secondaryOltStatus.ok
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                            : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                        }`}
                      >
                        {secondaryOltStatus.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        )}
                        <span>{secondaryOltStatus.message}</span>
                      </div>
                    )}
                  </div>

                  {oltStatus && (
                  <div className="space-y-2">
                    <div
                      className={`rounded-lg border px-2.5 py-2 flex items-start gap-1.5 text-[11px] ${
                        oltStatus.ok
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                          : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                      }`}
                    >
                      {oltStatus.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <span>{oltStatus.message}</span>
                    </div>

                    {!oltStatus.ok && oltStatus.cloudBlocked && (
                      <div className="rounded-lg bg-[#110C2E] border border-cyan-500/35 p-2.5 space-y-2 text-[11px]">
                        <div className="text-cyan-200 font-medium">
                          মোবাইল / লোকাল নেটওয়ার্ক থেকে বিকল্প Sync (ফায়ারওয়াল বাইপাস):
                        </div>
                        <p className="text-[#9E97C8] leading-relaxed">
                          "Open OLT" দিয়ে আপনার ফোনে OLT খুলুন এবং টেবিল/পেজ কপি করে এখানে বসান, অথবা Excel/HTML ফাইল আপলোড করুন। (পাবলিক Cloudflare Tunnel/NAT URL দিলে অটো-সিঙ্ক চলবে।)
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handlePasteFromClipboard}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-cyan-600/85 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                          >
                            <ClipboardPaste className="w-3 h-3" />
                            <span>Paste OLT Data</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => oltFileRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600/85 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            <span>Upload Excel / HTML</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyCDataExtractor}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#251E5D] hover:bg-[#31287A] text-violet-200 border border-[#3E3394] font-medium cursor-pointer"
                            title="PC ব্রাউজারে OLT লগইন ট্যাবের Console (F12)-এ পেস্ট করে ১ সেকেন্ডে সব ONU CSV/JSON কপি করুন"
                          >
                            {extractorCopied ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-cyan-300" />
                            )}
                            <span>
                              {extractorCopied ? 'Extractor Copied!' : 'Copy Browser Extractor'}
                            </span>
                          </button>
                        </div>
                        {pasteNotice && (
                          <div className="text-[10.5px] text-emerald-300 font-medium">
                            {pasteNotice}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Billing Web App Box */}
              <div className="rounded-xl bg-[#181242] border border-[#2E2569] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-violet-300">
                    <Users className="w-3.5 h-3.5" />
                    <span>Billing Web App (admin.bhola.net)</span>
                  </span>
                  <a
                    href={billingUrlInput}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Billing</span>
                  </a>
                </div>
                <input
                  type="text"
                  value={billingUrlInput}
                  onChange={(e) => setBillingUrlInput(e.target.value)}
                  placeholder="https://admin.bhola.net/index3.jsp বা mainPage.jsp?id=..."
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 font-mono text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={billingUser}
                    onChange={(e) => setBillingUser(e.target.value)}
                    placeholder="Billing User (optional)"
                    className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
                  />
                  <input
                    type="password"
                    value={billingPass}
                    onChange={(e) => setBillingPass(e.target.value)}
                    placeholder="Billing Password (optional)"
                    className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
                  />
                </div>
                {billingStatus && (
                  <div
                    className={`rounded-lg border px-2.5 py-2 flex items-start gap-1.5 text-[11px] ${
                      billingStatus.ok
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                    }`}
                  >
                    {billingStatus.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <span>{billingStatus.message}</span>
                  </div>
                )}
              </div>
            </div>
          </form>

          {/* Direct Excel Sheet (.xlsx / .xls / .csv) Importer Banner */}
          <div className="rounded-xl bg-[#110C2E] border border-emerald-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>এক্সেল সিট (.xlsx / .xls / .csv) সরাসরি আপলোড করুন</span>
              </div>
              <p className="text-[11px] text-[#9E97C8]">
                OLT ও কাস্টমার তথ্য একসাথে বা আলাদা শিটে থাকা যে কোনো Excel ফাইল আপলোড করলে অটো আলাদা ও ম্যাচ হয়ে যাবে
              </p>
              {excelImportNote && (
                <div className="text-[11px] font-medium text-cyan-300 pt-0.5">{excelImportNote}</div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={combinedExcelRef}
                type="file"
                accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv,.txt,.html,.json"
                onChange={(e) => handleUploadSpreadsheet(e, 'both')}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => combinedExcelRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Upload Excel (.xlsx / .xls)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadExcelWorkbook('olt_and_customers_template.xlsx', [
                    { name: 'OLT_ONUs', csvOrRows: buildOltCsvTemplate(currentOnus.slice(0, 5)) },
                    {
                      name: 'Billing_Customers',
                      csvOrRows: buildBillingCsvTemplate(
                        currentCustomers.slice(0, 5),
                        currentOnus
                      ),
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel Template</span>
              </button>
            </div>
          </div>

          {/* Dual Paste / Excel / CSV Upload Section */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* OLT Paste/Excel/CSV */}
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-white">
                  ২(ক). OLT ONU টেবিল / Excel / CSV ({oltParsed.onus.length} detected)
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={oltFileRef}
                    type="file"
                    accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.txt,.tsv,.json,.html"
                    onChange={(e) => handleUploadSpreadsheet(e, 'olt')}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => oltFileRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-cyan-300" />
                    <span>Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `olt_onus_${currentOnus.length}.csv`,
                        buildOltCsvTemplate(currentOnus)
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-300 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Template</span>
                  </button>
                </div>
              </div>
              <textarea
                ref={oltTextareaRef}
                rows={6}
                value={oltRawText}
                onChange={(e) => setOltRawText(e.target.value)}
                placeholder="C-DATA OLT থেকে ONU List টেবিল কপি করে এখানে পেস্ট করুন অথবা Excel (.xlsx/.xls/.csv/.html) আপলোড করুন..."
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] p-2.5 font-mono text-[11px] text-white placeholder:text-[#6B6399]"
              />
            </div>

            {/* Billing Paste/Excel/CSV */}
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-white">
                  ২(খ). Billing কাস্টমার টেবিল / Excel / CSV ({billingParsed.rows.length} detected)
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={billingFileRef}
                    type="file"
                    accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.txt,.tsv,.json,.html"
                    onChange={(e) => handleUploadSpreadsheet(e, 'billing')}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => billingFileRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-violet-300" />
                    <span>Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `bhola_billing_customers_${currentCustomers.length}.csv`,
                        buildBillingCsvTemplate(currentCustomers, currentOnus)
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-violet-300 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Template</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={6}
                value={billingRawText}
                onChange={(e) => setBillingRawText(e.target.value)}
                placeholder={`admin.bhola.net থেকে কাস্টমার তালিকা কপি করে পেস্ট করুন বা Excel ফাইল আপলোড করুন:\nCID, Name, Phone, Address, Package, Monthly_Fee, Status, ONU_MAC\n320224, Md. Harun Mia, 01714002100, Bhola Sadar, 40 Mbps, 800, Active, E0:67:B3:12:01:A4`}
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] p-2.5 font-mono text-[11px] text-white placeholder:text-[#6B6399]"
              />
            </div>
          </div>

          {/* Direct SNMP / Telnet OLT Auto-Sync & Merged API Panel */}
          <SnmpTelnetMergedPanel
            defaultOltIp={
              secondaryOltUrlInput.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0] ||
              '103.148.72.28'
            }
          />

          {/* Unified Auto-Link Summary */}
          <div className="rounded-xl bg-[#110C2E] border border-cyan-500/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Link2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">
                  Unified Merge Preview (একসাথে OLT + Billing ম্যাচিং)
                </div>
                <div className="text-[11px] text-[#9E97C8] font-mono tabular-nums mt-0.5">
                  OLT ONUs: <span className="text-emerald-300">{oltParsed.onus.length}</span> ·
                  Billing Customers:{' '}
                  <span className="text-violet-300">{linkPreview.customers.length}</span> ·
                  Auto-Linked OLT+Billing Pairs:{' '}
                  <span className="text-cyan-300 font-semibold">{linkPreview.linkedCount}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[#C4BEE8]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="unifiedSyncMode"
                  checked={syncMode === 'replace'}
                  onChange={() => setSyncMode('replace')}
                />
                <span className="text-amber-200 font-medium">
                  Replace All (আগের তথ্য মুছে নতুন তথ্য সেট)
                </span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="unifiedSyncMode"
                  checked={syncMode === 'merge'}
                  onChange={() => setSyncMode('merge')}
                />
                <span>Merge & Update</span>
              </label>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#140E38] border-t border-[#2D2468] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#9E97C8]">
            {onRequestClearAllData && (
              <button
                type="button"
                onClick={onRequestClearAllData}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>আগের সব তথ্য মুছুন (0)</span>
              </button>
            )}
            <span>অ্যাপ্লাই করলে Overview, Customers ও OLT + Web ট্যাবে একসাথে দেখাবে।</span>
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
              disabled={!canApply}
              onClick={handleApplyUnified}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Apply Unified OLT + Billing Data</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
