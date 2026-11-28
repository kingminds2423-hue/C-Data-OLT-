import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Columns2,
  ExternalLink,
  Globe,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Ruler,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { AutoSyncConfig, CustomerProfile, OltPort, OnuDevice } from '../types/olt';
import { SnmpTelnetMergedPanel } from './SnmpTelnetMergedPanel';

interface LiveOltPortalViewProps {
  oltPortalUrl: string;
  primaryCustomerUrl?: string;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  autoSyncConfig?: AutoSyncConfig;
  autoSyncing?: boolean;
  onUpdateAutoSyncConfig?: (cfg: AutoSyncConfig) => void;
  onTriggerSyncNow?: () => void;
  onUpdateOltPortalUrl: (url: string) => void;
  onUpdatePrimaryCustomerUrl?: (url: string) => void;
  onAddLiveOnuReading: (entry: {
    ponPortId: string;
    name: string;
    rxPowerDbm: number;
    txPowerDbm: number;
    cableLengthMeters: number;
  }) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenSyncModal?: () => void;
  onRequestClearAllData?: () => void;
}

interface ProbeResult {
  reachable: boolean;
  status?: number;
  latencyMs?: number;
  server?: string;
  origin?: string;
  error?: string;
}

function buildProxyUrl(targetUrl: string, mountPrefix: string, cacheKey: number): string {
  try {
    const u = new URL(targetUrl);
    const pathWithQuery = `${u.pathname}${u.search}`;
    const sep = pathWithQuery.includes('?') ? '&' : '?';
    return `${mountPrefix}${pathWithQuery}${sep}__oltOrigin=${encodeURIComponent(
      u.origin
    )}&_t=${cacheKey}`;
  } catch {
    return `${mountPrefix}/?_t=${cacheKey}`;
  }
}

export const LiveOltPortalView: React.FC<LiveOltPortalViewProps> = ({
  oltPortalUrl,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  ports,
  onus,
  customers = [],
  autoSyncConfig,
  autoSyncing = false,
  onUpdateAutoSyncConfig,
  onTriggerSyncNow,
  onUpdateOltPortalUrl,
  onUpdatePrimaryCustomerUrl,
  onAddLiveOnuReading,
  onOpenFiberAudit,
  onInspectLine,
  onOpenSyncModal,
  onRequestClearAllData,
}) => {
  const [layoutMode, setLayoutMode] = useState<'both' | 'olt' | 'customers'>('both');
  const [frameHeight, setFrameHeight] = useState<'compact' | 'tall'>('compact');

  // Permanent Fixed App & 1-Minute Auto-Sync quick editor
  const [showFixedEditor, setShowFixedEditor] = useState<boolean>(
    () => !autoSyncConfig?.fixedPermanent
  );
  const [fixedOltUser, setFixedOltUser] = useState(autoSyncConfig?.oltUsername || '');
  const [fixedOltPass, setFixedOltPass] = useState(autoSyncConfig?.oltPassword || '');
  const [fixedBillUser, setFixedBillUser] = useState(autoSyncConfig?.billingUsername || '');
  const [fixedBillPass, setFixedBillPass] = useState(autoSyncConfig?.billingPassword || '');

  // OLT Portal state
  const [oltUrlInput, setOltUrlInput] = useState(oltPortalUrl);
  const [oltProbe, setOltProbe] = useState<ProbeResult | null>(null);
  const [probingOlt, setProbingOlt] = useState(false);
  const [oltIframeKey, setOltIframeKey] = useState(0);
  const [forceEmbedOlt, setForceEmbedOlt] = useState(false);

  // Customers Web Portal state
  const [custUrlInput, setCustUrlInput] = useState(primaryCustomerUrl);
  const [custProbe, setCustProbe] = useState<ProbeResult | null>(null);
  const [probingCust, setProbingCust] = useState(false);
  const [custIframeKey, setCustIframeKey] = useState(0);
  const [forceEmbedCust, setForceEmbedCust] = useState(false);
  const [quickCid, setQuickCid] = useState('320224');

  // Unified data search & quick add
  const [unifiedSearch, setUnifiedSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPon, setNewPon] = useState('PON1');
  const [newName, setNewName] = useState('');
  const [newRx, setNewRx] = useState(-19.2);
  const [newTx, setNewTx] = useState(2.1);
  const [newMeters, setNewMeters] = useState(1250);

  useEffect(() => {
    if (autoSyncConfig?.oltUsername !== undefined) setFixedOltUser(autoSyncConfig.oltUsername);
    if (autoSyncConfig?.oltPassword !== undefined) setFixedOltPass(autoSyncConfig.oltPassword);
    if (autoSyncConfig?.billingUsername !== undefined)
      setFixedBillUser(autoSyncConfig.billingUsername);
    if (autoSyncConfig?.billingPassword !== undefined)
      setFixedBillPass(autoSyncConfig.billingPassword);
  }, [
    autoSyncConfig?.oltUsername,
    autoSyncConfig?.oltPassword,
    autoSyncConfig?.billingUsername,
    autoSyncConfig?.billingPassword,
  ]);

  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);

  const oltProxySrc = useMemo(
    () => buildProxyUrl(oltPortalUrl, '/api/proxy/olt', oltIframeKey),
    [oltPortalUrl, oltIframeKey]
  );

  const custProxySrc = useMemo(
    () => buildProxyUrl(primaryCustomerUrl, '/api/proxy/billing', custIframeKey),
    [primaryCustomerUrl, custIframeKey]
  );

  const probeEndpoint = useCallback(
    async (
      targetUrl: string,
      setProbing: React.Dispatch<React.SetStateAction<boolean>>,
      setResult: React.Dispatch<React.SetStateAction<ProbeResult | null>>
    ) => {
      setProbing(true);
      try {
        const resp = await fetch(`/api/olt/probe?url=${encodeURIComponent(targetUrl)}`);
        const data: ProbeResult = await resp.json();
        setResult(data);
      } catch {
        setResult({
          reachable: false,
          error: 'Failed to contact local proxy backend.',
        });
      } finally {
        setProbing(false);
      }
    },
    []
  );

  useEffect(() => {
    setOltUrlInput(oltPortalUrl);
    probeEndpoint(oltPortalUrl, setProbingOlt, setOltProbe);
  }, [oltPortalUrl, probeEndpoint]);

  useEffect(() => {
    setCustUrlInput(primaryCustomerUrl);
    probeEndpoint(primaryCustomerUrl, setProbingCust, setCustProbe);
  }, [primaryCustomerUrl, probeEndpoint]);

  const handleApplyOltUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = oltUrlInput.trim();
    if (!cleaned) return;
    onUpdateOltPortalUrl(cleaned);
    setOltIframeKey((k) => k + 1);
  };

  const handleApplyCustUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = custUrlInput.trim();
    if (!cleaned) return;
    onUpdatePrimaryCustomerUrl?.(cleaned);
    setCustIframeKey((k) => k + 1);
  };

  const handleOpenBholaCid = () => {
    const cidDigits = quickCid.replace(/\D/g, '') || '320224';
    const url = `https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=${cidDigits}#`;
    setCustUrlInput(url);
    onUpdatePrimaryCustomerUrl?.(url);
    setCustIframeKey((k) => k + 1);
  };

  const handleSaveFixedPortalsAndAutoSync = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAutoSyncConfig) return;
    const cleanOltUrl = oltUrlInput.trim() || oltPortalUrl;
    const cleanBillUrl = custUrlInput.trim() || primaryCustomerUrl;
    onUpdateAutoSyncConfig({
      ...(autoSyncConfig || {
        enabled: true,
        intervalSec: 60,
        oltUrl: cleanOltUrl,
        oltUsername: '',
        oltPassword: '',
        billingUrl: cleanBillUrl,
        billingUsername: '',
        billingPassword: '',
      }),
      enabled: true,
      fixedPermanent: true,
      intervalSec: autoSyncConfig?.intervalSec || 60,
      oltUrl: cleanOltUrl,
      oltUsername: fixedOltUser.trim(),
      oltPassword: fixedOltPass,
      billingUrl: cleanBillUrl,
      billingUsername: fixedBillUser.trim(),
      billingPassword: fixedBillPass,
    });
    setShowFixedEditor(false);
    setOltIframeKey((k) => k + 1);
    setCustIframeKey((k) => k + 1);
  };

  const handleToggleAutoSyncOnly = () => {
    if (!onUpdateAutoSyncConfig || !autoSyncConfig) return;
    onUpdateAutoSyncConfig({
      ...autoSyncConfig,
      enabled: !autoSyncConfig.enabled,
      intervalSec: autoSyncConfig.intervalSec || 60,
    });
  };

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    onAddLiveOnuReading({
      ponPortId: newPon,
      name: newName.trim() || `Live-ONU-${onus.length + 1}`,
      rxPowerDbm: Number(newRx),
      txPowerDbm: Number(newTx),
      cableLengthMeters: Number(newMeters) || 0,
    });
    setNewName('');
    setShowAddForm(false);
  };

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    }
    return map;
  }, [customers]);

  const filteredOnus = useMemo(() => {
    const q = unifiedSearch.trim().toLowerCase();
    if (!q) return onus;
    return onus.filter((o) => {
      const cust = customerByOnuId.get(o.id);
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        (cust?.fullName.toLowerCase().includes(q) ?? false) ||
        (cust?.customerCode.toLowerCase().includes(q) ?? false) ||
        (cust?.phone.toLowerCase().includes(q) ?? false)
      );
    });
  }, [onus, customerByOnuId, unifiedSearch]);

  const iframeHeightClass = frameHeight === 'tall' ? 'h-[640px]' : 'h-[470px]';

  return (
    <div className="space-y-4">
      {/* Top Unified Toolbar: Both Web Apps Together + Clear Old Data + Sync */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Columns2 className="w-4 h-4 text-cyan-400" />
            <h1 className="text-sm sm:text-base font-semibold text-white">
              OLT Web App + Customers Web App — একসাথে লাইভ প্যানেল
            </h1>
            <span className="px-2 py-0.5 rounded bg-[#110C2E] border border-[#342B75] text-[11px] font-mono text-cyan-300 tabular-nums">
              OLT: {onus.length} ONUs · Customers: {customers.length}
            </span>
          </div>
          <p className="text-xs text-[#9E97C8]">
            একই স্ক্রিনে সরাসরি Physical OLT Web ({oltPortalUrl}) এবং Customers Web App (admin.bhola.net) পাশাপাশি ব্যবহার করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Layout Switcher */}
          <div className="inline-flex items-center gap-1 bg-[#110C2E] p-1 rounded-lg border border-[#2D2468]">
            <button
              type="button"
              onClick={() => setLayoutMode('both')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                layoutMode === 'both' ? 'bg-cyan-600 text-white' : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              একসাথে (OLT + Customers)
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('olt')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                layoutMode === 'olt'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              OLT Web
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('customers')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                layoutMode === 'customers'
                  ? 'bg-violet-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Customers Web
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFrameHeight((h) => (h === 'compact' ? 'tall' : 'compact'))}
            className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
          >
            {frameHeight === 'compact' ? 'Tall Frames' : 'Compact Frames'}
          </button>

          {onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync OLT + Billing</span>
            </button>
          )}

          {onRequestClearAllData && (
            <button
              type="button"
              onClick={onRequestClearAllData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>আগের তথ্য মুছুন</span>
            </button>
          )}
        </div>
      </div>

      {/* Permanent Fixed Web Apps & 1-Minute Auto-Sync Control Bar */}
      {onUpdateAutoSyncConfig && (
        <div className="rounded-xl bg-[#181242] border border-cyan-500/40 p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border ${
                  autoSyncConfig?.fixedPermanent
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                <span>
                  {autoSyncConfig?.fixedPermanent
                    ? 'OLT ও Billing স্থায়ীভাবে Fixed'
                    : 'বার বার লগইন এড়াতে OLT ও Billing স্থায়ীভাবে Fix করুন'}
                </span>
              </span>
              {autoSyncConfig?.enabled && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 font-mono tabular-nums">
                  <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                  <span>
                    {autoSyncing
                      ? 'Syncing Now...'
                      : `${autoSyncConfig.intervalSec || 60}s Auto-Sync Active`}
                    {autoSyncConfig.lastSyncedAt ? ` · ${autoSyncConfig.lastSyncedAt}` : ''}
                  </span>
                </span>
              )}
              {autoSyncConfig?.lastOltStatus && autoSyncConfig.lastOltStatus !== 'idle' && (
                <span
                  title={autoSyncConfig.lastOltMessage}
                  className={`px-2 py-0.5 rounded font-mono text-[10.5px] border ${
                    autoSyncConfig.lastOltStatus === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                  }`}
                >
                  OLT: {autoSyncConfig.lastOltStatus === 'ok' ? 'Synced' : 'Local/FW'}
                </span>
              )}
              {autoSyncConfig?.lastBillingStatus && autoSyncConfig.lastBillingStatus !== 'idle' && (
                <span
                  title={autoSyncConfig.lastBillingMessage}
                  className={`px-2 py-0.5 rounded font-mono text-[10.5px] border ${
                    autoSyncConfig.lastBillingStatus === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                  }`}
                >
                  Billing:{' '}
                  {autoSyncConfig.lastBillingStatus === 'ok'
                    ? 'Synced'
                    : autoSyncConfig.lastBillingStatus === '2fa'
                    ? 'Needs 2-FA OTP (Below Frame)'
                    : 'Check Login'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {autoSyncConfig?.fixedPermanent && (
                <button
                  type="button"
                  onClick={handleToggleAutoSyncOnly}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                    autoSyncConfig.enabled
                      ? 'bg-cyan-600/85 hover:bg-cyan-500 border-cyan-400 text-white'
                      : 'bg-[#251E5D] hover:bg-[#31287A] border-[#3E3394] text-slate-200'
                  }`}
                >
                  {autoSyncConfig.enabled ? 'Pause 1m Auto-Sync' : 'Resume 1m Auto-Sync'}
                </button>
              )}
              {onTriggerSyncNow && (
                <button
                  type="button"
                  disabled={autoSyncing}
                  onClick={() => {
                    onTriggerSyncNow();
                    setOltIframeKey((k) => k + 1);
                    setCustIframeKey((k) => k + 1);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                  <span>Sync & Auto-Login Now</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowFixedEditor((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] font-medium cursor-pointer"
              >
                {showFixedEditor ? 'Hide Fixed Login Setup' : 'Edit Fixed Logins'}
              </button>
            </div>
          </div>

          {showFixedEditor && (
            <form
              onSubmit={handleSaveFixedPortalsAndAutoSync}
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[#28205C]"
            >
              <input
                type="text"
                value={fixedOltUser}
                onChange={(e) => setFixedOltUser(e.target.value)}
                placeholder="OLT Username (e.g. admin)"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <input
                type="password"
                value={fixedOltPass}
                onChange={(e) => setFixedOltPass(e.target.value)}
                placeholder="OLT Password"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <input
                type="text"
                value={fixedBillUser}
                onChange={(e) => setFixedBillUser(e.target.value)}
                placeholder="Billing Username"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <input
                type="password"
                value={fixedBillPass}
                onChange={(e) => setFixedBillPass(e.target.value)}
                placeholder="Billing Password"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" />
                <span>Fix Permanently (1m Sync)</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* Dual Side-by-Side Web Portals (OLT Web App + Customers Web App Together) */}
      <div
        className={`grid grid-cols-1 ${
          layoutMode === 'both' ? 'xl:grid-cols-2' : ''
        } gap-4 items-start`}
      >
        {/* PANE 1: OLT Web App */}
        {(layoutMode === 'both' || layoutMode === 'olt') && (
          <div className="rounded-xl bg-[#181242] border border-emerald-500/35 overflow-hidden flex flex-col">
            <div className="p-3.5 bg-[#130D3A] border-b border-[#2A2066] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-xs sm:text-sm font-semibold text-white">
                    ১. OLT Web App (C-DATA Console)
                  </h2>
                </div>
                <div className="text-[11px] font-mono">
                  {probingOlt ? (
                    <span className="text-cyan-300">Checking...</span>
                  ) : oltProbe?.reachable ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      Connected ({oltProbe.latencyMs}ms)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <AlertTriangle className="w-3 h-3" />
                      Firewall / Private IP
                    </span>
                  )}
                </div>
              </div>

              <form onSubmit={handleApplyOltUrl} className="flex flex-wrap items-center gap-1.5 text-xs">
                <input
                  type="url"
                  value={oltUrlInput}
                  onChange={(e) => setOltUrlInput(e.target.value)}
                  placeholder="http://103.158.206.4:6560/cgi/login.php"
                  className="flex-1 min-w-[180px] rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-[11px] text-white"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  Load
                </button>
                <button
                  type="button"
                  onClick={() => {
                    probeEndpoint(oltPortalUrl, setProbingOlt, setOltProbe);
                    setOltIframeKey((k) => k + 1);
                  }}
                  title="Reload OLT Web"
                  className="p-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${probingOlt ? 'animate-spin' : ''}`} />
                </button>
                <a
                  href={oltPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/35"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Direct Tab</span>
                </a>
              </form>
            </div>

            {oltProbe?.reachable || forceEmbedOlt ? (
              <iframe
                key={`olt-${oltIframeKey}`}
                src={oltProxySrc}
                title="Live OLT Web Console"
                className={`w-full ${iframeHeightClass} bg-white border-0`}
              />
            ) : (
              <div className="p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-xs sm:text-sm font-semibold text-white">
                      সরাসরি OLT সার্ভার ({oltPortalUrl}) ক্লাউড থেকে রিচ করা যাচ্ছে না
                    </h3>
                    <p className="text-[11px] text-[#C4BEE8] leading-relaxed">
                      লোকাল ISP আইপি হলে সরাসরি <strong>Direct Tab</strong>-এ খুলুন অথবা নিচ থেকে Proxy ফ্রেম লোড করার চেষ্টা করুন। তারপর <strong>Sync OLT + Billing</strong>-এ টেবিল পেস্ট/আপলোড করলে সব আসল তথ্য এখানে চলে আসবে।
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <a
                    href={oltPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open OLT Web</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setForceEmbedOlt(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Load OLT Frame Anyway</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PANE 2: Customers Billing Web App */}
        {(layoutMode === 'both' || layoutMode === 'customers') && (
          <div className="rounded-xl bg-[#181242] border border-violet-500/35 overflow-hidden flex flex-col">
            <div className="p-3.5 bg-[#130D3A] border-b border-[#2A2066] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-violet-400" />
                  <h2 className="text-xs sm:text-sm font-semibold text-white">
                    ২. Customers Web App (admin.bhola.net)
                  </h2>
                </div>
                <div className="text-[11px] font-mono">
                  {probingCust ? (
                    <span className="text-cyan-300">Checking...</span>
                  ) : custProbe?.reachable ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      Connected ({custProbe.latencyMs}ms)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <AlertTriangle className="w-3 h-3" />
                      Check URL / Network
                    </span>
                  )}
                </div>
              </div>

              <form onSubmit={handleApplyCustUrl} className="flex flex-wrap items-center gap-1.5 text-xs">
                <input
                  type="url"
                  value={custUrlInput}
                  onChange={(e) => setCustUrlInput(e.target.value)}
                  placeholder="https://admin.bhola.net/index3.jsp"
                  className="flex-1 min-w-[180px] rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-[11px] text-white"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                >
                  Load
                </button>
                <button
                  type="button"
                  onClick={() => {
                    probeEndpoint(primaryCustomerUrl, setProbingCust, setCustProbe);
                    setCustIframeKey((k) => k + 1);
                  }}
                  title="Reload Customers Web"
                  className="p-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${probingCust ? 'animate-spin' : ''}`} />
                </button>
                <a
                  href={primaryCustomerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/35"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Direct Tab</span>
                </a>
              </form>

              {/* Quick Bhola.net Presets (Login vs Direct Customer CID) */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    const url = 'https://admin.bhola.net/index3.jsp';
                    setCustUrlInput(url);
                    onUpdatePrimaryCustomerUrl?.(url);
                    setCustIframeKey((k) => k + 1);
                  }}
                  className="px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-violet-200 cursor-pointer"
                >
                  index3.jsp (Login)
                </button>
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={quickCid}
                    onChange={(e) => setQuickCid(e.target.value)}
                    placeholder="CID"
                    className="w-20 rounded bg-[#110C2E] border border-[#342B75] px-2 py-1 font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={handleOpenBholaCid}
                    className="px-2 py-1 rounded bg-indigo-600/85 hover:bg-indigo-500 text-white font-medium cursor-pointer"
                  >
                    Open CID Details
                  </button>
                </div>
              </div>
            </div>

            {custProbe?.reachable || forceEmbedCust ? (
              <iframe
                key={`cust-${custIframeKey}`}
                src={custProxySrc}
                title="Live Customers Web Portal"
                className={`w-full ${iframeHeightClass} bg-white border-0`}
              />
            ) : (
              <div className="p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-xs sm:text-sm font-semibold text-white">
                      সরাসরি Customers Web ({primaryCustomerUrl}) সংযুক্ত করা যাচ্ছে না
                    </h3>
                    <p className="text-[11px] text-[#C4BEE8] leading-relaxed">
                      <strong>Direct Tab</strong> দিয়ে admin.bhola.net খুলুন অথবা নিচ থেকে Proxy ফ্রেম লোড করুন।
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <a
                    href={primaryCustomerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Customers Web</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setForceEmbedCust(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Load Customers Frame Anyway</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Unified OLT + Customer Records Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* PON Ports Overview */}
        <div className="xl:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-white">PON Ports ({ponPorts.length})</h3>
            </div>
            <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
              {ponPorts.filter((p) => p.status === 'Up').length}/{ponPorts.length} Active
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {ponPorts.slice(0, 4).map((p) => {
              const lineOnus = onus.filter((o) => o.ponPortId === p.id);
              const onlineLineOnus = lineOnus.filter((o) => o.status === 'Online').length;
              return (
                <div
                  key={p.id}
                  className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono font-semibold text-white">
                      {p.label} ({p.slotPort})
                    </div>
                    <div className="text-[11px] text-[#9E97C8] font-mono tabular-nums">
                      ONU: {onlineLineOnus}/{lineOnus.length}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={
                        p.status === 'Up' ? 'text-emerald-400 font-semibold' : 'text-slate-400'
                      }
                    >
                      {p.status}
                    </div>
                    <div className="text-[11px] text-cyan-300">
                      {p.txPowerDbm !== null ? `${p.txPowerDbm.toFixed(2)} dBm` : '--'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Unified OLT + Customer Records Table */}
        <div className="xl:col-span-8 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ruler className="w-4 h-4 text-emerald-400" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  একসাথে OLT লাইন ও কাস্টমার তালিকা ({filteredOnus.length} ONUs · {customers.length} Customers)
                </h3>
                <p className="text-[11px] text-[#9E97C8]">
                  নতুন সিঙ্ক করা OLT পাওয়ার, দৈর্ঘ্য এবং বিলিং কাস্টমারের নাম/মোবাইল একসাথে দেখুন
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={unifiedSearch}
                  onChange={(e) => setUnifiedSearch(e.target.value)}
                  placeholder="Search Customer / ONU / MAC..."
                  className="w-48 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Line</span>
              </button>
            </div>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleSaveReading}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs"
            >
              <div>
                <label className="block text-[11px] text-[#9E97C8] mb-1">PON লাইন</label>
                <select
                  value={newPon}
                  onChange={(e) => setNewPon(e.target.value)}
                  className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 text-white"
                >
                  {ponPorts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.slotPort})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#9E97C8] mb-1">ONU নাম / লাইন</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bhola-Pop-1"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9E97C8] mb-1">Rx Power (dBm)</label>
                <input
                  type="number"
                  step="0.01"
                  value={newRx}
                  onChange={(e) => setNewRx(parseFloat(e.target.value) || 0)}
                  className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9E97C8] mb-1">Length (Meter)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    value={newMeters}
                    onChange={(e) => setNewMeters(parseInt(e.target.value, 10) || 0)}
                    className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 font-mono text-white"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer shrink-0"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                  <th className="py-2 pr-2">Customer & Billing</th>
                  <th className="py-2 pr-2">OLT Line / ONU</th>
                  <th className="py-2 pr-2 text-right">Rx (dBm)</th>
                  <th className="py-2 pr-2 text-right">Length (m)</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#251E58]">
                {filteredOnus.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9E97C8]">
                      কোনো পুরনো তথ্য নেই। উপরের <strong>Sync OLT + Billing</strong> বাটনে চাপ দিয়ে নতুন আসল তথ্য যুক্ত করুন।
                    </td>
                  </tr>
                ) : (
                  filteredOnus.slice(0, 100).map((onu) => {
                    const cust = customerByOnuId.get(onu.id);
                    const meters = Math.round(onu.distanceKm * 1000);
                    const weak = onu.rxPowerDbm !== null && onu.rxPowerDbm < -25;
                    return (
                      <tr
                        key={onu.id}
                        onClick={() => onInspectLine?.(onu)}
                        className="hover:bg-white/[0.04] cursor-pointer"
                      >
                        <td className="py-2 pr-2">
                          {cust ? (
                            <div>
                              <div className="font-medium text-white">{cust.fullName}</div>
                              <div className="text-[10.5px] font-mono text-[#9E97C8]">
                                {cust.customerCode} · {cust.phone} · ৳{cust.monthlyFeeBdt}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#7870A6]">Unlinked ONU</span>
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          <div className="flex items-center gap-1.5">
                            <Radio
                              className={`w-3 h-3 shrink-0 ${
                                onu.status === 'Online' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            />
                            <span className="font-medium text-white truncate max-w-[150px]">
                              {onu.name}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums pl-4 flex flex-wrap items-center gap-1">
                            <span>{onu.ponPortId}/ONU {onu.onuIndex} ·</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInspectLine?.(onu);
                              }}
                              title="MAC চাপুন: Length, Power, Ping, Down/Up, TJ, Fiber ও Splitter রিপোর্ট"
                              className="text-cyan-300 hover:text-cyan-200 underline font-semibold cursor-pointer"
                            >
                              {onu.mac}
                            </button>
                            <span>· {onu.status}</span>
                          </div>
                        </td>
                        <td
                          className={`py-2 pr-2 text-right font-mono tabular-nums whitespace-nowrap ${
                            weak ? 'text-rose-400 font-semibold' : 'text-emerald-300'
                          }`}
                        >
                          {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                        </td>
                        <td className="py-2 pr-2 text-right font-mono text-cyan-300 tabular-nums whitespace-nowrap">
                          {meters.toLocaleString()} m
                        </td>
                        <td
                          className="py-2 text-right space-x-1 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFiberAudit(onu.id)}
                            title="Run Fiber Loss Audit"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 cursor-pointer"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            <span>Audit</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Live SNMP / Telnet Auto-Sync & Firestore Real-Time Merged Table */}
      <SnmpTelnetMergedPanel defaultOltIp="103.148.72.28" defaultExpanded={true} />
    </div>
  );
};
