import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Monitor,
  Network,
  Radio,
  RefreshCw,
  Router,
  Save,
  Server,
  Settings,
  ShieldCheck,
  Terminal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { getInMemoryAuthToken } from '../utils/oltAuth';
import {
  CustomerProfile,
  CustomerRouterConfig,
  OnuDevice,
  RouterBrandKey,
} from '../types/olt';
import {
  ROUTER_BRAND_OPTIONS,
  ROUTER_BRAND_PRESETS,
  buildDefaultRouterConfig,
  buildMikrotikDstNatCommand,
  buildSafeRouterUrl,
  classifyIpv4AccessType,
  sanitizeRouterHostInput,
} from '../utils/routerBrands';

interface RemoteRouterSetupModalProps {
  customer: CustomerProfile;
  linkedOnu?: OnuDevice | null;
  readOnly?: boolean;
  onSaveRouterConfig: (customerId: string, config: CustomerRouterConfig) => void;
  onClose: () => void;
}

type ModalTab = 'login' | 'setup' | 'live-frame';

async function buildApiAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const firebaseToken = auth.currentUser
    ? await auth.currentUser.getIdToken().catch(() => null)
    : null;
  const memToken = getInMemoryAuthToken();
  const token = firebaseToken || memToken;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export const RemoteRouterSetupModal: React.FC<RemoteRouterSetupModalProps> = ({
  customer,
  linkedOnu = null,
  readOnly = false,
  onSaveRouterConfig,
  onClose,
}) => {
  const initialCfg = useMemo(
    () => buildDefaultRouterConfig(customer, linkedOnu),
    [customer, linkedOnu]
  );

  const [activeTab, setActiveTab] = useState<ModalTab>('login');
  const [brand, setBrand] = useState<RouterBrandKey>(initialCfg.brand);
  const [model, setModel] = useState<string>(initialCfg.model || '');
  const [protocol, setProtocol] = useState<'http' | 'https'>(initialCfg.protocol);
  const [accessHost, setAccessHost] = useState<string>(initialCfg.accessHost);
  const [managementPort, setManagementPort] = useState<number>(initialCfg.managementPort);
  const [wanMode, setWanMode] = useState<CustomerRouterConfig['wanMode']>(initialCfg.wanMode);
  const [remoteMgmtEnabled, setRemoteMgmtEnabled] = useState<boolean>(
    initialCfg.remoteMgmtEnabled
  );
  const [tr069Enabled, setTr069Enabled] = useState<boolean>(Boolean(initialCfg.tr069Enabled));
  const [adminUsername, setAdminUsername] = useState<string>(initialCfg.adminUsername);
  const [passwordHint, setPasswordHint] = useState<string>(initialCfg.passwordHint || '');
  const [hasSavedPassword, setHasSavedPassword] = useState<boolean>(
    Boolean(initialCfg.hasSavedPassword)
  );
  const [vaultPasswordInput, setVaultPasswordInput] = useState<string>('');
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [showVaultInput, setShowVaultInput] = useState<boolean>(false);
  const [wifiSsid, setWifiSsid] = useState<string>(initialCfg.wifiSsid || '');
  const [lanIp, setLanIp] = useState<string>(initialCfg.lanIp || '192.168.0.1');
  const [setupStatus, setSetupStatus] = useState<CustomerRouterConfig['setupStatus']>(
    initialCfg.setupStatus
  );
  const [notes, setNotes] = useState<string>(initialCfg.notes || '');

  // Probe & Proxy states
  const [probing, setProbing] = useState<boolean>(false);
  const [probeResult, setProbeResult] = useState<{
    reachable: boolean;
    isPrivateOrCgnat?: boolean;
    latencyMs?: number | null;
    detectedTitle?: string;
    messageBn: string;
  } | null>(
    initialCfg.lastProbeMessage
      ? {
          reachable: Boolean(initialCfg.lastReachable),
          latencyMs: initialCfg.lastLatencyMs,
          detectedTitle: initialCfg.lastDetectedTitle,
          messageBn: initialCfg.lastProbeMessage,
        }
      : null
  );

  const [creatingSession, setCreatingSession] = useState<boolean>(false);
  const [proxySession, setProxySession] = useState<{
    proxyPath: string;
    targetOrigin: string;
    expiresAt: string;
  } | null>(null);
  const [proxyError, setProxyError] = useState<string | null>(null);

  const [vaultBusy, setVaultBusy] = useState<boolean>(false);
  const [vaultStatusMsg, setVaultStatusMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<boolean>(false);

  // MikroTik NAT helper state
  const [ispPublicGatewayIp, setIspPublicGatewayIp] = useState<string>('103.158.206.4');
  const [natExternalPort, setNatExternalPort] = useState<number>(() => {
    const digits = customer.customerCode.replace(/\D/g, '');
    const suffix = digits ? Number(digits.slice(-3)) : 80;
    return 18000 + (suffix % 1000);
  });

  const preset = ROUTER_BRAND_PRESETS[brand];
  const cleanHost = useMemo(() => sanitizeRouterHostInput(accessHost), [accessHost]);
  const ipClassification = useMemo(() => classifyIpv4AccessType(cleanHost), [cleanHost]);
  const directRouterUrl = useMemo(
    () => buildSafeRouterUrl({ protocol, accessHost: cleanHost, managementPort }),
    [protocol, cleanHost, managementPort]
  );

  const mikrotikCommands = useMemo(
    () =>
      buildMikrotikDstNatCommand({
        publicGatewayIp: ispPublicGatewayIp,
        externalPort: natExternalPort,
        customerSessionIp: cleanHost || customer.sessionIp || '100.64.x.x',
        routerPort: managementPort,
        customerCode: customer.customerCode,
      }),
    [ispPublicGatewayIp, natExternalPort, cleanHost, customer.sessionIp, managementPort, customer.customerCode]
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const headers = await buildApiAuthHeaders(false);
        const resp = await fetch(
          `/api/router/vault/${encodeURIComponent(customer.id)}/status`,
          { headers }
        );
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          hasSavedPassword?: boolean;
        } | null;
        if (active && data?.ok && typeof data.hasSavedPassword === 'boolean') {
          setHasSavedPassword(data.hasSavedPassword);
        }
      } catch {
        // ignore background status check errors
      }
    })();
    return () => {
      active = false;
    };
  }, [customer.id]);

  const copyToClipboard = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleSelectBrand = (nextBrand: RouterBrandKey) => {
    setBrand(nextBrand);
    const nextPreset = ROUTER_BRAND_PRESETS[nextBrand];
    if (!lanIp || lanIp === preset.defaultLanIp) {
      setLanIp(nextPreset.defaultLanIp);
    }
    if (!adminUsername || adminUsername === preset.defaultUsername) {
      setAdminUsername(nextPreset.defaultUsername);
    }
    if (managementPort === preset.defaultPort) {
      setManagementPort(nextPreset.defaultPort);
    }
  };

  const buildCurrentConfig = (override?: Partial<CustomerRouterConfig>): CustomerRouterConfig => ({
    brand,
    model: model.trim() || undefined,
    protocol,
    accessHost: cleanHost,
    managementPort: Math.max(1, Math.min(65535, Math.round(Number(managementPort) || 8080))),
    wanMode,
    remoteMgmtEnabled,
    tr069Enabled,
    adminUsername: adminUsername.trim() || 'admin',
    passwordHint: passwordHint.trim() || undefined,
    hasSavedPassword,
    wifiSsid: wifiSsid.trim() || undefined,
    lanIp: lanIp.trim() || preset.defaultLanIp,
    setupStatus,
    lastProbedAt: initialCfg.lastProbedAt,
    lastReachable: probeResult ? probeResult.reachable : initialCfg.lastReachable,
    lastLatencyMs: probeResult ? probeResult.latencyMs : initialCfg.lastLatencyMs,
    lastDetectedTitle: probeResult ? probeResult.detectedTitle : initialCfg.lastDetectedTitle,
    lastProbeMessage: probeResult ? probeResult.messageBn : initialCfg.lastProbeMessage,
    notes: notes.trim() || undefined,
    updatedAt: new Date().toISOString(),
    ...override,
  });

  const handleSaveProfile = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (readOnly) return;
    const computedStatus: CustomerRouterConfig['setupStatus'] =
      setupStatus === 'ready' || (remoteMgmtEnabled && Boolean(cleanHost))
        ? 'ready'
        : cleanHost
        ? 'guide-pending'
        : 'not-configured';
    setSetupStatus(computedStatus);
    onSaveRouterConfig(customer.id, buildCurrentConfig({ setupStatus: computedStatus }));
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2200);
  };

  const handleProbeRouter = async () => {
    if (!cleanHost) {
      setProbeResult({
        reachable: false,
        messageBn: 'অনুগ্রহ করে আগে রাউটারের WAN/PPPoE IP বা DDNS হোস্ট লিখুন।',
      });
      return;
    }
    setProbing(true);
    setProxyError(null);
    try {
      const headers = await buildApiAuthHeaders(true);
      const resp = await fetch('/api/router/probe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          protocol,
          host: cleanHost,
          port: managementPort,
        }),
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        reachable?: boolean;
        isPrivateOrCgnat?: boolean;
        latencyMs?: number;
        detectedTitle?: string;
        messageBn?: string;
        error?: string;
      } | null;

      const nextProbe = {
        reachable: Boolean(data?.reachable),
        isPrivateOrCgnat: Boolean(data?.isPrivateOrCgnat),
        latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : null,
        detectedTitle: data?.detectedTitle,
        messageBn:
          data?.messageBn ||
          data?.error ||
          'রাউটার প্রোব সম্পন্ন করা যায়নি।',
      };
      setProbeResult(nextProbe);

      if (!readOnly) {
        const nextStatus: CustomerRouterConfig['setupStatus'] = nextProbe.reachable
          ? 'ready'
          : setupStatus;
        if (nextProbe.reachable) {
          setRemoteMgmtEnabled(true);
          setSetupStatus('ready');
        }
        onSaveRouterConfig(
          customer.id,
          buildCurrentConfig({
            setupStatus: nextStatus,
            remoteMgmtEnabled: nextProbe.reachable ? true : remoteMgmtEnabled,
            lastProbedAt: new Date().toISOString(),
            lastReachable: nextProbe.reachable,
            lastLatencyMs: nextProbe.latencyMs,
            lastDetectedTitle: nextProbe.detectedTitle,
            lastProbeMessage: nextProbe.messageBn,
          })
        );
      }
    } catch {
      setProbeResult({
        reachable: false,
        messageBn: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।',
      });
    } finally {
      setProbing(false);
    }
  };

  const handleLaunchProxyTunnel = async (openInTab = false) => {
    if (!cleanHost) return;
    setCreatingSession(true);
    setProxyError(null);
    try {
      const headers = await buildApiAuthHeaders(true);
      const resp = await fetch('/api/router/session', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          protocol,
          host: cleanHost,
          port: managementPort,
          customerId: customer.id,
          customerName: customer.fullName,
        }),
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        proxyPath?: string;
        targetOrigin?: string;
        expiresAt?: string;
        isPrivateOrCgnat?: boolean;
        error?: string;
      } | null;
      if (!resp.ok || !data?.ok || !data.proxyPath) {
        setProxyError(data?.error || 'রিমোট রাউটার প্রক্সি সেশন চালু করা যায়নি।');
        return;
      }
      setProxySession({
        proxyPath: data.proxyPath,
        targetOrigin: data.targetOrigin || directRouterUrl || '',
        expiresAt: data.expiresAt || '',
      });
      if (openInTab) {
        const win = window.open(data.proxyPath, '_blank', 'noopener,noreferrer');
        if (!win) {
          setActiveTab('live-frame');
        }
      } else {
        setActiveTab('live-frame');
      }
    } catch {
      setProxyError('সার্ভার প্রক্সি টানেল চালু করতে সমস্যা হয়েছে।');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleSaveVaultPassword = async () => {
    if (readOnly || !vaultPasswordInput.trim()) return;
    setVaultBusy(true);
    setVaultStatusMsg(null);
    try {
      const headers = await buildApiAuthHeaders(true);
      const resp = await fetch(`/api/router/vault/${encodeURIComponent(customer.id)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ password: vaultPasswordInput }),
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        hasSavedPassword?: boolean;
        error?: string;
      } | null;
      if (!resp.ok || !data?.ok) {
        setVaultStatusMsg(data?.error || 'পাসওয়ার্ড সেভ করা যায়নি।');
        return;
      }
      setHasSavedPassword(true);
      setRevealedPassword(vaultPasswordInput);
      setVaultPasswordInput('');
      setVaultStatusMsg('পাসওয়ার্ড এনক্রিপ্টেড ভল্টে নিরাপদভাবে সংরক্ষণ হয়েছে।');
      onSaveRouterConfig(customer.id, buildCurrentConfig({ hasSavedPassword: true }));
    } catch {
      setVaultStatusMsg('ভল্টে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleRevealVaultPassword = async () => {
    if (revealedPassword !== null) {
      setRevealedPassword(null);
      return;
    }
    setVaultBusy(true);
    setVaultStatusMsg(null);
    try {
      const headers = await buildApiAuthHeaders(false);
      const resp = await fetch(
        `/api/router/vault/${encodeURIComponent(customer.id)}/reveal`,
        { headers }
      );
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        password?: string;
        error?: string;
      } | null;
      if (!resp.ok || !data?.ok || typeof data.password !== 'string') {
        setVaultStatusMsg(
          data?.error ||
            'পাসওয়ার্ড দেখতে Google Cloud Sign-In অথবা User Account দিয়ে লগইন করুন।'
        );
        return;
      }
      setRevealedPassword(data.password);
    } catch {
      setVaultStatusMsg('পাসওয়ার্ড ডিক্রিপ্ট করা যায়নি।');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleDeleteVaultPassword = async () => {
    if (readOnly) return;
    setVaultBusy(true);
    try {
      const headers = await buildApiAuthHeaders(false);
      await fetch(`/api/router/vault/${encodeURIComponent(customer.id)}`, {
        method: 'DELETE',
        headers,
      });
      setHasSavedPassword(false);
      setRevealedPassword(null);
      setVaultStatusMsg('সেভ করা পাসওয়ার্ড মুছে ফেলা হয়েছে।');
      onSaveRouterConfig(customer.id, buildCurrentConfig({ hasSavedPassword: false }));
    } catch {
      setVaultStatusMsg('পাসওয়ার্ড মুছে ফেলা যায়নি।');
    } finally {
      setVaultBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2.5 sm:p-4">
      <div className="w-full max-w-5xl max-h-[94vh] rounded-2xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Router className="w-5 h-5 text-cyan-400 shrink-0" />
              <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                দূর থেকে রাউটারে লগইন ও সেট-আপ — {customer.fullName}
              </h2>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/35">
                {customer.customerCode}
              </span>
              {setupStatus === 'ready' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 text-[11px] font-semibold">
                  <CheckCircle2 className="w-3 h-3" />
                  Remote Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/35 text-[11px] font-semibold">
                  <Settings className="w-3 h-3" />
                  Setup Required
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#9E97C8] mt-1 font-mono">
              <span>Phone: {customer.phone || 'N/A'}</span>
              {customer.sessionIp && (
                <span className="text-cyan-300">Live PPPoE IP: {customer.sessionIp}</span>
              )}
              {customer.routerMac && <span>Router MAC: {customer.routerMac}</span>}
              {linkedOnu && (
                <span className="text-emerald-300">
                  {linkedOnu.ponPortId}/ONU #{linkedOnu.onuIndex} ·{' '}
                  {linkedOnu.rxPowerDbm !== null ? `${linkedOnu.rxPowerDbm.toFixed(2)} dBm` : linkedOnu.status}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 pt-3 bg-[#140E38]/70 border-b border-[#2D2468] flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('login')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg border-b-2 font-semibold transition-colors cursor-pointer ${
              activeTab === 'login'
                ? 'border-cyan-400 text-cyan-300 bg-[#181242]'
                : 'border-transparent text-[#9E97C8] hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>১. রিমোট লগইন ও কানেকশন টেস্ট</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg border-b-2 font-semibold transition-colors cursor-pointer ${
              activeTab === 'setup'
                ? 'border-violet-400 text-violet-200 bg-[#181242]'
                : 'border-transparent text-[#9E97C8] hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>২. রাউটার রিমোট সেট-আপ গাইড ও MikroTik NAT</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('live-frame')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-t-lg border-b-2 font-semibold transition-colors cursor-pointer ${
              activeTab === 'live-frame'
                ? 'border-emerald-400 text-emerald-300 bg-[#181242]'
                : 'border-transparent text-[#9E97C8] hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>৩. লাইভ রাউটার প্যানেল</span>
            {proxySession && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 text-xs">
          {activeTab === 'login' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Top Quick Actions & Connection Bar */}
              <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <Network className="w-4 h-4 text-cyan-400" />
                    <span>রিমোট রাউটার ঠিকানা ও ব্র্যান্ড প্রোফাইল</span>
                  </div>
                  {customer.sessionIp && cleanHost !== customer.sessionIp && (
                    <button
                      type="button"
                      onClick={() => setAccessHost(customer.sessionIp || '')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 font-mono cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Use Live PPPoE IP ({customer.sessionIp})</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-3">
                    <label className="block text-[#9E97C8] mb-1">রাউটার ব্র্যান্ড</label>
                    <select
                      value={brand}
                      disabled={readOnly}
                      onChange={(e) => handleSelectBrand(e.target.value as RouterBrandKey)}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
                    >
                      {ROUTER_BRAND_OPTIONS.map((b) => (
                        <option key={b.key} value={b.key}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[#9E97C8] mb-1">প্রোটোকল</label>
                    <select
                      value={protocol}
                      disabled={readOnly}
                      onChange={(e) => setProtocol(e.target.value === 'https' ? 'https' : 'http')}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    >
                      <option value="http">HTTP</option>
                      <option value="https">HTTPS</option>
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[#9E97C8] mb-1">
                      WAN / PPPoE IP বা DDNS হোস্ট *
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={accessHost}
                      onChange={(e) => setAccessHost(e.target.value)}
                      placeholder={customer.sessionIp || '103.x.x.x or myrouter.ddns.net'}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white placeholder:text-[#6E669E]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[#9E97C8] mb-1">রিমোট পোর্ট (Port)</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        disabled={readOnly}
                        value={managementPort}
                        onChange={(e) => setManagementPort(Number(e.target.value) || 8080)}
                        className="w-24 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[8080, 8081, 8888, 80].map((p) => (
                          <button
                            key={p}
                            type="button"
                            disabled={readOnly}
                            onClick={() => setManagementPort(p)}
                            className={`px-1.5 py-1 rounded text-[10.5px] font-mono border cursor-pointer ${
                              managementPort === p
                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                : 'bg-[#181242] border-[#342B75] text-[#9E97C8] hover:text-white'
                            }`}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* IP Access Type Diagnostic Pill */}
                <div
                  className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
                    ipClassification.cloudReachableLikely
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      নেটওয়ার্ক ধরন: <strong>{ipClassification.labelBn}</strong>
                    </span>
                  </div>
                  {directRouterUrl && (
                    <span className="font-mono text-[11px] text-white bg-[#181242] px-2 py-0.5 rounded border border-[#342B75]">
                      {directRouterUrl}
                    </span>
                  )}
                </div>

                {/* Model, SSID, LAN IP, WAN Mode */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">মডেল (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder={preset.popularModels[0]}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#6E669E]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1 flex items-center gap-1">
                      <Wifi className="w-3 h-3 text-cyan-400" />
                      <span>Wi-Fi SSID নাম</span>
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="e.g. Karim_Home_5G"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#6E669E]"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">লোকাল LAN IP</label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={lanIp}
                      onChange={(e) => setLanIp(e.target.value)}
                      placeholder={preset.defaultLanIp}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">WAN সংযোগ মোড</label>
                    <select
                      value={wanMode}
                      disabled={readOnly}
                      onChange={(e) =>
                        setWanMode(e.target.value as CustomerRouterConfig['wanMode'])
                      }
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
                    >
                      <option value="public-pppoe">Public IP / DDNS</option>
                      <option value="cgnat-mikrotik-nat">CGNAT + MikroTik NAT</option>
                      <option value="nat-isp-lan">Private ISP Pool (10.x)</option>
                      <option value="bridge-onu">ONU Bridge + Router PPPoE</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Credentials & Encrypted Vault */}
              <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <KeyRound className="w-4 h-4 text-amber-300" />
                    <span>রাউটার লগইন ইউজার ও পাসওয়ার্ড ভল্ট (সুরক্ষিত)</span>
                  </div>
                  {hasSavedPassword && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 text-[11px]">
                      <Lock className="w-3 h-3" />
                      Encrypted Vault Saved
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Admin Username</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        disabled={readOnly}
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(e.target.value)}
                        placeholder="admin"
                        className="flex-1 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                      />
                      <button
                        type="button"
                        onClick={() => copyToClipboard('user', adminUsername)}
                        className="p-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                        title="Copy username"
                      >
                        {copiedKey === 'user' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[#9E97C8] mb-1">Password Hint / নোট (নিরাপদ)</label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={passwordHint}
                      onChange={(e) => setPasswordHint(e.target.value)}
                      placeholder="e.g. ISP standard / Last 4 phone"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#6E669E]"
                    />
                  </div>

                  <div>
                    <label className="block text-[#9E97C8] mb-1">
                      রিমোট অ্যাডমিন পাসওয়ার্ড (সার্ভার ভল্ট)
                    </label>
                    {!readOnly && (
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <input
                            type={showVaultInput ? 'text' : 'password'}
                            value={vaultPasswordInput}
                            onChange={(e) => setVaultPasswordInput(e.target.value)}
                            placeholder={
                              hasSavedPassword ? 'নতুন পাসওয়ার্ড দিয়ে আপডেট করুন' : 'পাসওয়ার্ড লিখুন'
                            }
                            className="w-full rounded-lg bg-[#181242] border border-[#342B75] pl-3 pr-8 py-2 font-mono text-white placeholder:text-[#6E669E]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowVaultInput((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                          >
                            {showVaultInput ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={vaultBusy || !vaultPasswordInput.trim()}
                          onClick={handleSaveVaultPassword}
                          className="px-2.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    )}
                    {hasSavedPassword && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <button
                          type="button"
                          disabled={vaultBusy}
                          onClick={handleRevealVaultPassword}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 cursor-pointer"
                        >
                          {revealedPassword !== null ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                          <span>{revealedPassword !== null ? 'Hide' : 'Reveal Saved'}</span>
                        </button>
                        {revealedPassword !== null && (
                          <>
                            <span className="font-mono text-emerald-300 bg-[#181242] px-2 py-0.5 rounded border border-emerald-500/35">
                              {revealedPassword}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard('pass', revealedPassword)}
                              className="p-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                              title="Copy password"
                            >
                              {copiedKey === 'pass' ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </>
                        )}
                        {!readOnly && (
                          <button
                            type="button"
                            disabled={vaultBusy}
                            onClick={handleDeleteVaultPassword}
                            className="p-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                            title="Delete saved password"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {vaultStatusMsg && (
                  <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5">
                    {vaultStatusMsg}
                  </div>
                )}

                <div>
                  <label className="block text-[#9E97C8] mb-1">টেকনিশিয়ান নোট / রিমোট রুল</label>
                  <input
                    type="text"
                    disabled={readOnly}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="যেমন: PPPoE পাসওয়ার্ড রিসেট করা হয়েছে, MikroTik পোর্ট 18080 ফরওয়ার্ডেড"
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#6E669E]"
                  />
                </div>
              </div>

              {/* Connection Probe & Launch Controls */}
              <div className="rounded-xl bg-[#110C2E] border border-cyan-500/35 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>রাউটার কানেকশন টেস্ট ও রিমোট লগইন</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={probing || !cleanHost}
                      onClick={handleProbeRouter}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                      <span>{probing ? 'টেস্ট হচ্ছে...' : 'কানেকশন টেস্ট (Probe)'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={creatingSession || !cleanHost}
                      onClick={() => handleLaunchProxyTunnel(false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>
                        {creatingSession ? 'টানেল খুলছে...' : 'অ্যাপের ভিতরে লগইন (Proxy)'}
                      </span>
                    </button>

                    {directRouterUrl && (
                      <a
                        href={directRouterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Direct Open (ISP LAN)</span>
                      </a>
                    )}

                    {directRouterUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(
                            'summary',
                            `Customer: ${customer.fullName} (${customer.customerCode})\nRouter URL: ${directRouterUrl}\nBrand: ${preset.label}\nUsername: ${adminUsername}${
                              passwordHint ? `\nHint: ${passwordHint}` : ''
                            }`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
                      >
                        {copiedKey === 'summary' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'summary' ? 'Copied Info' : 'Copy Details'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {probeResult && (
                  <div
                    className={`rounded-lg border px-3.5 py-2.5 space-y-1.5 ${
                      probeResult.reachable
                        ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-400/40 text-rose-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {probeResult.reachable ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                      )}
                      <span>{probeResult.messageBn}</span>
                    </div>
                    {probeResult.isPrivateOrCgnat && (
                      <div className="text-[11px] text-amber-100/90 pl-6">
                        টিপস: আপনি যদি আপনার অফিস/ISP ওয়াইফাইয়ে থাকেন তাহলে উপরের{' '}
                        <strong>&ldquo;Direct Open (ISP LAN)&rdquo;</strong> বাটনে চাপ দিয়ে সরাসরি{' '}
                        <span className="font-mono">{directRouterUrl}</span> খুলতে পারবেন; অথবা{' '}
                        <button
                          type="button"
                          onClick={() => setActiveTab('setup')}
                          className="underline text-cyan-300 font-semibold cursor-pointer"
                        >
                          ২য় ট্যাবে গিয়ে MikroTik Port-Forward কমান্ড নিন
                        </button>
                        ।
                      </div>
                    )}
                  </div>
                )}

                {proxyError && (
                  <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-rose-200 flex items-center justify-between gap-2">
                    <span>{proxyError}</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('setup')}
                      className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-semibold shrink-0 cursor-pointer"
                    >
                      Setup Guide দেখুন
                    </button>
                  </div>
                )}
              </div>

              {/* Save Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={readOnly}
                      checked={remoteMgmtEnabled}
                      onChange={(e) => setRemoteMgmtEnabled(e.target.checked)}
                      className="rounded border-[#342B75] bg-[#110C2E]"
                    />
                    <span>কাস্টমারের রাউটারে Remote Management (WAN Access) অন করা আছে</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  {savedBanner && (
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      সেভ হয়েছে!
                    </span>
                  )}
                  {!readOnly && (
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>রাউটার সেটিংস সেভ করুন</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}

          {activeTab === 'setup' && (
            <div className="space-y-4">
              {/* Brand Setup Checklist */}
              <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white text-sm">
                      {preset.label} রাউটার রিমোট সেট-আপ গাইড (একবার সেট করলে দূর থেকে সবসময় লগইন হবে)
                    </div>
                    <div className="text-[11px] text-cyan-300 font-mono mt-0.5">
                      Menu Path: {preset.remoteMenuPathEn}
                    </div>
                  </div>
                  <select
                    value={brand}
                    disabled={readOnly}
                    onChange={(e) => handleSelectBrand(e.target.value as RouterBrandKey)}
                    className="rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 text-white"
                  >
                    {ROUTER_BRAND_OPTIONS.map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono text-[11px]">
                  <div className="rounded-lg bg-[#181242] border border-[#2E2569] p-2.5">
                    <div className="text-[#9E97C8] font-sans">রাউটার LAN গেটওয়ে</div>
                    <div className="text-white font-semibold mt-0.5">
                      http://{lanIp || preset.defaultLanIp}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#181242] border border-[#2E2569] p-2.5">
                    <div className="text-[#9E97C8] font-sans">রিমোট ম্যানেজমেন্ট পোর্ট</div>
                    <div className="text-cyan-300 font-semibold mt-0.5">
                      {managementPort} (HTTP/HTTPS)
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#181242] border border-[#2E2569] p-2.5">
                    <div className="text-[#9E97C8] font-sans">অনুমোদিত রিমোট IP</div>
                    <div className="text-emerald-300 font-semibold mt-0.5">
                      255.255.255.255 / 0.0.0.0
                    </div>
                  </div>
                </div>

                <ol className="space-y-2 pl-4 list-decimal text-slate-200 leading-relaxed">
                  {preset.setupStepsBn.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>

                <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/30 px-3 py-2 text-[11px] text-cyan-200">
                  <strong>টিপস:</strong> {preset.remoteIpRuleNoteBn}
                  {preset.mikrotikTipBn ? ` · ${preset.mikrotikTipBn}` : ''}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#251E58]">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={remoteMgmtEnabled}
                        onChange={(e) => {
                          setRemoteMgmtEnabled(e.target.checked);
                          if (e.target.checked && cleanHost) setSetupStatus('ready');
                        }}
                      />
                      <span>Remote Web Management অন করা হয়েছে</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={tr069Enabled}
                        onChange={(e) => setTr069Enabled(e.target.checked)}
                      />
                      <span>TR-069 / ACS সাপোর্ট সক্রিয়</span>
                    </label>
                  </div>

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleSaveProfile()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>সেট-আপ সম্পন্ন হিসেবে সেভ করুন</span>
                    </button>
                  )}
                </div>
              </div>

              {/* MikroTik NAT Port-Forward Generator for CGNAT / Private PPPoE IPs */}
              <div className="rounded-xl bg-[#110C2E] border border-violet-500/35 p-4 space-y-3">
                <div className="flex items-center gap-2 font-semibold text-violet-200">
                  <Terminal className="w-4 h-4 text-violet-400" />
                  <span>
                    MikroTik NAT Port-Forward জেনারেটর (CGNAT 100.64.x.x বা প্রাইভেট PPPoE IP-র জন্য)
                  </span>
                </div>
                <p className="text-[11px] text-[#B5AFDA]">
                  যদি কাস্টমারের রাউটার পাবলিক IP না পায় (যেমন 100.64.x.x বা 10.x.x.x), তবে আপনার প্রধান MikroTik রাউটারে নিচের ১টি রুল যোগ করলে বিশ্বের যেকোনো জায়গা থেকে{' '}
                  <span className="font-mono text-cyan-300">
                    http://{ispPublicGatewayIp}:{natExternalPort}
                  </span>{' '}
                  দিয়ে এই কাস্টমারের রাউটারে লগইন করা যাবে।
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">আপনার ISP MikroTik Public IP</label>
                    <input
                      type="text"
                      value={ispPublicGatewayIp}
                      onChange={(e) => setIspPublicGatewayIp(e.target.value)}
                      placeholder="103.158.206.4"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">পাবলিক ফরওয়ার্ড পোর্ট</label>
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={natExternalPort}
                      onChange={(e) => setNatExternalPort(Number(e.target.value) || 18080)}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={() => copyToClipboard('mikrotik', mikrotikCommands)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                    >
                      {copiedKey === 'mikrotik' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'mikrotik' ? 'Copied!' : 'Copy MikroTik CLI'}</span>
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setAccessHost(ispPublicGatewayIp.trim());
                          setManagementPort(natExternalPort);
                          setWanMode('cgnat-mikrotik-nat');
                          setActiveTab('login');
                        }}
                        className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                        title="এই Public IP ও Port ফর্মে বসাও"
                      >
                        Apply IP:Port
                      </button>
                    )}
                  </div>
                </div>

                <pre className="rounded-lg bg-[#09061A] border border-[#2D2468] p-3 font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
                  {mikrotikCommands}
                </pre>
              </div>
            </div>
          )}

          {activeTab === 'live-frame' && (
            <div className="space-y-3">
              {proxySession ? (
                <>
                  <div className="rounded-xl bg-[#110C2E] border border-emerald-500/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11.5px] text-emerald-200">
                      <Server className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Tunnel Active → {proxySession.targetOrigin}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={proxySession.proxyPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>New Tab</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setProxySession(null)}
                        className="px-2.5 py-1 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                      >
                        Close Tunnel
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-[#342B75] bg-white h-[60vh]">
                    <iframe
                      title={`Remote Router ${customer.fullName}`}
                      src={proxySession.proxyPath}
                      sandbox="allow-forms allow-scripts allow-same-origin"
                      className="w-full h-full border-0"
                    />
                  </div>
                </>
              ) : (
                <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-8 text-center space-y-3">
                  <Monitor className="w-8 h-8 text-cyan-400 mx-auto" />
                  <div className="text-sm font-semibold text-white">
                    এখনো কোনো রিমোট প্রক্সি সেশন চালু করা হয়নি
                  </div>
                  <p className="text-[#9E97C8] max-w-md mx-auto">
                    রাউটারের IP ও Port যাচাই করে নিচের বাটনে চাপ দিন অথবা &ldquo;Direct Open (ISP LAN)&rdquo; দিয়ে সরাসরি খুলুন।
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={creatingSession || !cleanHost}
                      onClick={() => handleLaunchProxyTunnel(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                    >
                      <Monitor className="w-4 h-4" />
                      <span>{creatingSession ? 'খুলছে...' : 'প্রক্সি প্যানেল চালু করুন'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('login')}
                      className="px-4 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white cursor-pointer"
                    >
                      ফিরে যান
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
