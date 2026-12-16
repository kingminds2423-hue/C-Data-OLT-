import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Cable,
  CheckCircle2,
  Cloud,
  Columns2,
  Cpu,
  ExternalLink,
  GitBranch,
  GitCompareArrows,
  Globe,
  Layers,
  Link2,
  MessageSquareWarning,
  Network,
  Pin,
  Plus,
  Radio,
  Receipt,
  RefreshCw,
  Ruler,
  Search,
  Server,
  Settings,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  AlarmEntry,
  AutoSyncConfig,
  BillingPortalSummary,
  CustomerProfile,
  FiberHealthAlert,
  FieldWorkOrder,
  NavTab,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonThresholdConfig,
  PortalPermissionKey,
} from '../types/olt';
import { DEFAULT_PON_THRESHOLDS } from '../utils/ponThresholds';
import { auditCableInfrastructure } from '../utils/opticalCableAuditEngine';
import { BillingPortalSummaryCards } from './BillingPortalSummaryCards';
import { SnmpTelnetMergedPanel } from './SnmpTelnetMergedPanel';
import type { PortalSectionKey } from './SynchronizedPortalsMatrix';
import { Lock } from 'lucide-react';
import { PORTAL_BRAND_THEMES, PortalBrandLogo } from './PortalLogos';

interface LiveOltPortalViewProps {
  oltPortalUrl: string;
  primaryCustomerUrl?: string;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  systemInfo?: OltSystemInfo;
  billingSummary?: BillingPortalSummary | null;
  thresholds?: PonThresholdConfig;
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  fieldTasks?: FieldWorkOrder[];
  initialPortalSection?: PortalSectionKey;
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
  onNavigateTab?: (tab: NavTab) => void;
  onOpenTopologyMap?: () => void;
  onOpenCableRoutes?: () => void;
  onOpenSplitters?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenWebLinks?: () => void;
  allowedPortals?: Record<PortalPermissionKey, boolean>;
  canViewFinancials?: boolean;
  readOnly?: boolean;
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
  systemInfo,
  billingSummary = null,
  thresholds = DEFAULT_PON_THRESHOLDS,
  alarms = [],
  fiberHealthAlerts = [],
  fieldTasks = [],
  initialPortalSection = 'olt',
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
  onNavigateTab,
  onOpenTopologyMap,
  onOpenCableRoutes,
  onOpenSplitters,
  onOpenDriveBackup,
  onOpenWebLinks,
  allowedPortals,
  canViewFinancials = true,
  readOnly = false,
}) => {
  const canSeePortalSection = useCallback(
    (section: PortalSectionKey): boolean => {
      if (!allowedPortals) return true;
      if (section === 'olt') return Boolean(allowedPortals.olt);
      if (section === 'billing') return Boolean(allowedPortals.billing);
      if (section === 'auditor') return Boolean(allowedPortals.fiberAuditor);
      if (section === 'complaints') return Boolean(allowedPortals.complaints);
      if (section === 'sfp') return Boolean(allowedPortals.sfp);
      if (section === 'other') return Boolean(allowedPortals.otherPortals);
      if (section === 'split') return Boolean(allowedPortals.olt && allowedPortals.billing);
      return true;
    },
    [allowedPortals]
  );

  const [activePortal, setActivePortal] = useState<PortalSectionKey>(initialPortalSection);
  const [frameHeight, setFrameHeight] = useState<'compact' | 'tall'>('compact');
  const [globalPortalSearch, setGlobalPortalSearch] = useState('');

  useEffect(() => {
    if (canSeePortalSection(initialPortalSection)) {
      setActivePortal(initialPortalSection);
    } else {
      const firstAllowed = (['billing', 'olt', 'auditor', 'complaints', 'sfp', 'other'] as PortalSectionKey[]).find(
        (k) => canSeePortalSection(k)
      );
      if (firstAllowed) setActivePortal(firstAllowed);
    }
  }, [initialPortalSection, canSeePortalSection]);

  // Permanent Fixed App & 1-Minute Auto-Sync quick editor
  const [showFixedEditor, setShowFixedEditor] = useState<boolean>(false);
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

  // Searches per separated portal
  const [oltSearch, setOltSearch] = useState('');
  const [billingSearch, setBillingSearch] = useState('');
  const [billingStatusFilter, setBillingStatusFilter] = useState<
    'All' | 'Active' | 'Online' | 'Due' | 'Suspended'
  >('All');

  // Quick Add ONU reading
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
  const sfpPorts = useMemo(
    () =>
      ports.filter(
        (p) => p.media === 'Fiber' || p.group === 'PON' || p.group === 'GE_SFP' || p.group === 'XGE'
      ),
    [ports]
  );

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

  const onuById = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) {
      map.set(o.id, o);
    }
    return map;
  }, [onus]);

  const filteredOnus = useMemo(() => {
    const q = oltSearch.trim().toLowerCase();
    if (!q) return onus;
    return onus.filter((o) => {
      const cust = customerByOnuId.get(o.id);
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        (cust?.fullName.toLowerCase().includes(q) ?? false) ||
        (cust?.customerCode.toLowerCase().includes(q) ?? false)
      );
    });
  }, [onus, customerByOnuId, oltSearch]);

  const filteredCustomers = useMemo(() => {
    const q = billingSearch.trim().toLowerCase();
    return customers.filter((c) => {
      if (billingStatusFilter === 'Active' && c.billingStatus !== 'Active') return false;
      if (billingStatusFilter === 'Due' && c.billingStatus !== 'Due') return false;
      if (billingStatusFilter === 'Suspended' && c.billingStatus !== 'Suspended') return false;
      if (
        billingStatusFilter === 'Online' &&
        !(c.connectionStatus === 'Online' || (!c.connectionStatus && c.billingStatus === 'Active'))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customers, billingSearch, billingStatusFilter]);

  const cableAuditReport = useMemo(
    () => auditCableInfrastructure(ports, onus, customers, thresholds, '1490'),
    [ports, onus, customers, thresholds]
  );

  const openFieldTasks = useMemo(
    () => fieldTasks.filter((t) => t.status === 'pending' || t.status === 'in-progress'),
    [fieldTasks]
  );
  const resolvedFieldTasks = useMemo(
    () => fieldTasks.filter((t) => t.status === 'verified-resolved'),
    [fieldTasks]
  );
  const unackAlarms = useMemo(() => alarms.filter((a) => !a.acknowledged), [alarms]);
  const unackFiberAlerts = useMemo(
    () => fiberHealthAlerts.filter((f) => !f.acknowledged),
    [fiberHealthAlerts]
  );

  const iframeHeightClass = frameHeight === 'tall' ? 'h-[620px]' : 'h-[460px]';

  const allPortalNavTabs: Array<{
    id: PortalSectionKey;
    label: string;
    badge?: string | number;
    icon: React.ComponentType<{ className?: string }>;
    activeCls: string;
  }> = [
    {
      id: 'olt',
      label: 'OLT Portal',
      badge: `${onus.filter((o) => o.status === 'Online').length}/${onus.length}`,
      icon: Server,
      activeCls: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
    },
    {
      id: 'billing',
      label: 'Billing Portal',
      badge: customers.length,
      icon: Receipt,
      activeCls: 'bg-sky-500/20 border-sky-400/50 text-sky-200',
    },
    {
      id: 'auditor',
      label: 'Optical Fiber Auditor',
      badge: `${cableAuditReport.kpis.failCount + cableAuditReport.kpis.warnCount} alerts`,
      icon: Cable,
      activeCls: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200',
    },
    {
      id: 'complaints',
      label: 'Complaint System',
      badge: openFieldTasks.length + unackAlarms.length,
      icon: MessageSquareWarning,
      activeCls: 'bg-amber-500/20 border-amber-400/50 text-amber-200',
    },
    {
      id: 'sfp',
      label: 'SFP Portals',
      badge: `${sfpPorts.filter((p) => p.status === 'Up').length}/${sfpPorts.length}`,
      icon: Activity,
      activeCls: 'bg-teal-500/20 border-teal-400/50 text-teal-200',
    },
    {
      id: 'other',
      label: 'Other Portals',
      icon: Layers,
      activeCls: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200',
    },
    {
      id: 'split',
      label: 'Split (OLT + Billing)',
      icon: Columns2,
      activeCls: 'bg-violet-500/20 border-violet-400/50 text-violet-200',
    },
  ];
  const portalNavTabs = allPortalNavTabs.filter((t) => canSeePortalSection(t.id));

  const unifiedSearchMatches = useMemo(() => {
    const q = globalPortalSearch.trim().toLowerCase();
    if (!q) return null;
    const matchedCustomers = canSeePortalSection('billing')
      ? customers
          .filter(
            (c) =>
              c.fullName.toLowerCase().includes(q) ||
              c.customerCode.toLowerCase().includes(q) ||
              c.phone.toLowerCase().includes(q) ||
              c.address.toLowerCase().includes(q) ||
              (c.routerMac || '').toLowerCase().includes(q)
          )
          .slice(0, 8)
      : [];
    const matchedOnus = canSeePortalSection('olt')
      ? onus
          .filter(
            (o) =>
              o.name.toLowerCase().includes(q) ||
              o.mac.toLowerCase().includes(q) ||
              o.sn.toLowerCase().includes(q) ||
              o.ponPortId.toLowerCase().includes(q) ||
              o.location.toLowerCase().includes(q)
          )
          .slice(0, 8)
      : [];
    const matchedAudits = canSeePortalSection('auditor')
      ? cableAuditReport.links
          .filter(
            (l) =>
              l.onu.name.toLowerCase().includes(q) ||
              l.onu.mac.toLowerCase().includes(q) ||
              l.cableTrace.ponPortId.toLowerCase().includes(q) ||
              (l.customer?.fullName || '').toLowerCase().includes(q)
          )
          .slice(0, 8)
      : [];
    const matchedComplaints = canSeePortalSection('complaints')
      ? fieldTasks
          .filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              (t.customerName || '').toLowerCase().includes(q) ||
              (t.onuName || '').toLowerCase().includes(q) ||
              (t.customerPhone || '').toLowerCase().includes(q) ||
              t.areaZone.toLowerCase().includes(q)
          )
          .slice(0, 8)
      : [];
    const matchedSfp = canSeePortalSection('sfp')
      ? sfpPorts
          .filter(
            (p) =>
              p.label.toLowerCase().includes(q) ||
              p.slotPort.toLowerCase().includes(q) ||
              (p.alias || '').toLowerCase().includes(q)
          )
          .slice(0, 8)
      : [];
    return {
      matchedCustomers,
      matchedOnus,
      matchedAudits,
      matchedComplaints,
      matchedSfp,
      total:
        matchedCustomers.length +
        matchedOnus.length +
        matchedAudits.length +
        matchedComplaints.length +
        matchedSfp.length,
    };
  }, [globalPortalSearch, canSeePortalSection, customers, onus, cableAuditReport.links, fieldTasks, sfpPorts]);

  // Reusable OLT Web Pane
  const renderOltWebPane = () => (
    <div className="relative rounded-xl bg-[#0D1426] border border-emerald-500/40 overflow-hidden flex flex-col">
      <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.olt.topAccentBarClass}`} />
      <div className="p-3.5 bg-[#0A101F] border-b border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PortalBrandLogo portal="olt" size="sm" />
            <h2 className="text-xs sm:text-sm font-semibold text-white truncate">
              OLT Web Console {systemInfo ? `(${systemInfo.hostname} · ${systemInfo.mgmtIp})` : ''}
            </h2>
          </div>
          <div className="text-[11px] font-mono tabular-nums">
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
            readOnly={readOnly}
            placeholder="http://103.158.206.4:6560/cgi/login.php"
            className="flex-1 min-w-[180px] rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 font-mono text-[11px] text-white read-only:opacity-75"
          />
          {!readOnly && (
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Load
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              probeEndpoint(oltPortalUrl, setProbingOlt, setOltProbe);
              setOltIframeKey((k) => k + 1);
            }}
            title="Reload OLT Web"
            className="p-1.5 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingOlt ? 'animate-spin' : ''}`} />
          </button>
          <a
            href={oltPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/35 whitespace-nowrap"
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
              <p className="text-[11px] text-slate-300 leading-relaxed">
                লোকাল ISP আইপি হলে সরাসরি <strong>Direct Tab</strong>-এ খুলুন অথবা নিচ থেকে Proxy ফ্রেম লোড করার চেষ্টা করুন। তারপর <strong>Sync Portals</strong>-এ টেবিল সিঙ্ক করলে সব আসল তথ্য এখানে চলে আসবে।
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 text-slate-200 border border-slate-700/80 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Load OLT Frame Anyway</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Reusable Billing Web Pane
  const renderBillingWebPane = () => (
    <div className="relative rounded-xl bg-[#0D1426] border border-sky-500/40 overflow-hidden flex flex-col">
      <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.billing.topAccentBarClass}`} />
      <div className="p-3.5 bg-[#0A101F] border-b border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PortalBrandLogo portal="billing" size="sm" />
            <h2 className="text-xs sm:text-sm font-semibold text-white truncate">
              Billing Web App (admin.bhola.net)
            </h2>
          </div>
          <div className="text-[11px] font-mono tabular-nums">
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
            readOnly={readOnly}
            placeholder="https://admin.bhola.net/index3.jsp"
            className="flex-1 min-w-[180px] rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 font-mono text-[11px] text-white read-only:opacity-75"
          />
          {!readOnly && (
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
            >
              Load
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              probeEndpoint(primaryCustomerUrl, setProbingCust, setCustProbe);
              setCustIframeKey((k) => k + 1);
            }}
            title="Reload Billing Web"
            className="p-1.5 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingCust ? 'animate-spin' : ''}`} />
          </button>
          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/35 whitespace-nowrap"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Direct Tab</span>
          </a>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                const url = 'https://admin.bhola.net/index3.jsp';
                setCustUrlInput(url);
                onUpdatePrimaryCustomerUrl?.(url);
                setCustIframeKey((k) => k + 1);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700/80 text-sky-200 cursor-pointer"
            >
              index3.jsp (Login)
            </button>
          )}
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              value={quickCid}
              onChange={(e) => setQuickCid(e.target.value)}
              placeholder="CID"
              className="w-24 rounded-lg bg-[#080D1A] border border-slate-700/80 px-2 py-1 font-mono text-white"
            />
            <button
              type="button"
              onClick={handleOpenBholaCid}
              className="px-2.5 py-1 rounded-lg bg-indigo-600/85 hover:bg-indigo-500 text-white font-medium cursor-pointer"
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
          title="Live Billing Web Portal"
          className={`w-full ${iframeHeightClass} bg-white border-0`}
        />
      ) : (
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-xs sm:text-sm font-semibold text-white">
                সরাসরি Billing Web ({primaryCustomerUrl}) সংযুক্ত করা যাচ্ছে না
              </h3>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                <strong>Direct Tab</strong> দিয়ে admin.bhola.net খুলুন অথবা নিচ থেকে Proxy ফ্রেম লোড করুন।
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <a
              href={primaryCustomerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Billing Web</span>
            </a>
            <button
              type="button"
              onClick={() => setForceEmbedCust(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 text-slate-200 border border-slate-700/80 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Load Billing Frame Anyway</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Top Synchronized Multi-Portal Command Header */}
      <div className="relative overflow-hidden rounded-2xl bg-[#0D1426] border border-cyan-500/30 p-4 space-y-3.5 shadow-[0_18px_45px_-22px_rgba(6,182,212,0.3)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-400 via-cyan-400 to-violet-400"
        />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <PortalBrandLogo portal="split" size="md" />
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  {autoSyncConfig?.enabled && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      autoSyncing ? 'bg-sky-400' : 'bg-emerald-400'
                    }`}
                  />
                </span>
                <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-white">
                  Synchronized Digital Portals Workspace
                </h1>
                <span className="text-[11px] font-mono text-cyan-300 tabular-nums">
                  · OLT {onus.length} ONUs · Billing {customers.length} · SFP {sfpPorts.length} ·
                  Complaints {openFieldTasks.length + unackAlarms.length}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Billing, OLT, Optical Fiber Auditor, Complaint System, SFP Telemetry এবং অন্যান্য পোর্টাল আলাদা আলাদাভাবে সুন্দর ডিজিটাল লেআউটে সিনক্রোনাইজড।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
            {readOnly && (
              <span className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 font-semibold">
                <Lock className="w-3.5 h-3.5" />
                <span>Read-Only & Search View (Edit/Delete বন্ধ)</span>
              </span>
            )}

            {(activePortal === 'olt' || activePortal === 'billing' || activePortal === 'split') && (
              <button
                type="button"
                onClick={() => setFrameHeight((h) => (h === 'compact' ? 'tall' : 'compact'))}
                className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 text-slate-200 border border-slate-700/80 cursor-pointer whitespace-nowrap"
              >
                {frameHeight === 'compact' ? 'Tall Frame' : 'Compact Frame'}
              </button>
            )}

            {!readOnly && onTriggerSyncNow && (
              <button
                type="button"
                disabled={autoSyncing}
                onClick={() => {
                  onTriggerSyncNow();
                  setOltIframeKey((k) => k + 1);
                  setCustIframeKey((k) => k + 1);
                }}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                <span>{autoSyncing ? 'Syncing All...' : 'Sync All Portals'}</span>
              </button>
            )}

            {!readOnly && onOpenSyncModal && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 text-cyan-200 border border-slate-700/80 font-semibold cursor-pointer whitespace-nowrap"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Sync Setup</span>
              </button>
            )}

            {!readOnly && onRequestClearAllData && (
              <button
                type="button"
                onClick={onRequestClearAllData}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>আগের তথ্য মুছুন</span>
              </button>
            )}
          </div>
        </div>

        {/* Cross-Portal Unified Search & Troubleshoot Bar */}
        <div className="rounded-xl bg-[#0A101F] border border-cyan-500/30 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalPortalSearch}
                onChange={(e) => setGlobalPortalSearch(e.target.value)}
                placeholder="সকল অনুমোদিত পোর্টালে সার্চ করুন (গ্রাহক নাম / CID / ফোন / ONU MAC / PON / কমপ্লেইন / SFP)..."
                className="w-full rounded-lg bg-[#080D1A] border border-slate-700/80 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
              />
            </div>
            {globalPortalSearch && (
              <button
                type="button"
                onClick={() => setGlobalPortalSearch('')}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {unifiedSearchMatches && (
            <div className="rounded-lg bg-[#080D1A] border border-slate-800 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300">
                <span>Search Diagnostics ({unifiedSearchMatches.total} matches found)</span>
                {readOnly && <span className="text-amber-300">Read-Only Inspect</span>}
              </div>
              {unifiedSearchMatches.total === 0 ? (
                <div className="text-slate-400 py-2">
                  &ldquo;{globalPortalSearch}&rdquo;-এর সাথে কোনো গ্রাহক, ONU, ফাইবার বা কমপ্লেইন তথ্য পাওয়া যায়নি।
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {unifiedSearchMatches.matchedCustomers.map((c) => {
                    const linkedOnu = c.linkedOnuId ? onuById.get(c.linkedOnuId) : undefined;
                    return (
                      <div
                        key={`sc-${c.id}`}
                        className="rounded-lg bg-[#0D1426] border border-sky-500/30 p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono text-sky-300">BILLING PORTAL</span>
                          <span className="font-mono text-[10px] text-emerald-300">
                            {c.billingStatus}
                          </span>
                        </div>
                        <div className="font-semibold text-white truncate">{c.fullName}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {c.customerCode} · {c.phone}
                          {canViewFinancials ? ` · ৳${c.monthlyFeeBdt}` : ''}
                        </div>
                        {linkedOnu && onInspectLine && (
                          <button
                            type="button"
                            onClick={() => onInspectLine(linkedOnu)}
                            className="mt-1 px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[10.5px] font-semibold cursor-pointer"
                          >
                            লাইন বিস্তারিত দেখুন (Inspect)
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {unifiedSearchMatches.matchedOnus.map((o) => (
                    <div
                      key={`so-${o.id}`}
                      className="rounded-lg bg-[#0D1426] border border-emerald-500/30 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-emerald-300">OLT PORTAL</span>
                        <span
                          className={`font-mono text-[10px] ${
                            o.status === 'Online' ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {o.status}
                        </span>
                      </div>
                      <div className="font-semibold text-white truncate">{o.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {o.ponPortId} · {o.mac} ·{' '}
                        {o.rxPowerDbm !== null ? `${o.rxPowerDbm.toFixed(2)} dBm` : 'LOS'} ·{' '}
                        {Math.round(o.distanceKm * 1000)}m
                      </div>
                      {onInspectLine && (
                        <button
                          type="button"
                          onClick={() => onInspectLine(o)}
                          className="mt-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10.5px] font-semibold cursor-pointer"
                        >
                          সমস্যা যাচাই (Diagnose)
                        </button>
                      )}
                    </div>
                  ))}
                  {unifiedSearchMatches.matchedAudits.map((l) => (
                    <div
                      key={`sa-${l.id}`}
                      className="rounded-lg bg-[#0D1426] border border-cyan-500/30 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-cyan-300">FIBER AUDITOR</span>
                        <span className="font-mono text-[10px] text-cyan-200">{l.verdict}</span>
                      </div>
                      <div className="font-semibold text-white truncate">{l.onu.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {l.distanceKm.toFixed(2)}km · Loss {l.actualTotalLossDb.toFixed(2)} dB · Core #
                        {l.cableTrace.oltCoreNumber}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenFiberAudit(l.onu.id)}
                        className="mt-1 px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[10.5px] font-semibold cursor-pointer"
                      >
                        OTDR Audit দেখুন
                      </button>
                    </div>
                  ))}
                  {unifiedSearchMatches.matchedComplaints.map((t) => (
                    <div
                      key={`st-${t.id}`}
                      className="rounded-lg bg-[#0D1426] border border-amber-500/30 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-amber-300">COMPLAINT SYSTEM</span>
                        <span className="font-mono text-[10px] text-amber-200">{t.status}</span>
                      </div>
                      <div className="font-semibold text-white truncate">{t.title}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {t.customerName || t.onuName} · {t.areaZone}
                      </div>
                    </div>
                  ))}
                  {unifiedSearchMatches.matchedSfp.map((p) => (
                    <div
                      key={`ss-${p.id}`}
                      className="rounded-lg bg-[#0D1426] border border-teal-500/30 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-teal-300">SFP TELEMETRY</span>
                        <span className="font-mono text-[10px] text-teal-200">{p.status}</span>
                      </div>
                      <div className="font-semibold text-white truncate">
                        {p.label} ({p.slotPort})
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        Tx {p.txPowerDbm ?? '--'} dBm · Temp {p.temperatureC ?? '--'}°C
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Separated Portal Navigation Bar */}
        <div
          role="tablist"
          aria-label="Separated Digital Portals"
          className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800"
        >
          {portalNavTabs.map((tab) => {
            const isActive = activePortal === tab.id;
            const brandTheme = PORTAL_BRAND_THEMES[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActivePortal(tab.id)}
                className={`min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                  isActive
                    ? brandTheme.tabActiveClass
                    : 'bg-[#0A101F] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                }`}
              >
                <PortalBrandLogo portal={tab.id} size="xs" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="font-mono text-[10.5px] opacity-85 tabular-nums">
                    · {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Synchronized Auto-Sync Credentials & Status Strip (Admin Only) */}
        {!readOnly && onUpdateAutoSyncConfig && (
          <div className="rounded-lg bg-[#0A101F] border border-slate-800 px-3.5 py-2.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-slate-200 font-semibold">
                  <Pin className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    {autoSyncConfig?.fixedPermanent
                      ? 'Fixed Auto-Sync Active'
                      : 'Permanent Auto-Login Ready'}
                  </span>
                </span>
                <span className="text-slate-400">
                  Interval: {autoSyncConfig?.intervalSec || 60}s · Last:{' '}
                  {autoSyncConfig?.lastSyncedAt || 'Pending'}
                </span>
                <span
                  className={
                    autoSyncConfig?.lastOltStatus === 'ok'
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }
                >
                  OLT: {autoSyncConfig?.lastOltStatus || 'idle'}
                </span>
                <span
                  className={
                    autoSyncConfig?.lastBillingStatus === 'ok'
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }
                >
                  Billing: {autoSyncConfig?.lastBillingStatus || 'idle'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {autoSyncConfig?.fixedPermanent && (
                  <button
                    type="button"
                    onClick={handleToggleAutoSyncOnly}
                    className="px-2.5 py-1 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700/80 text-slate-200 font-medium cursor-pointer"
                  >
                    {autoSyncConfig.enabled ? 'Pause Auto-Sync' : 'Resume Auto-Sync'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowFixedEditor((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-[#080D1A] hover:bg-slate-800 border border-slate-700/80 text-cyan-200 font-medium cursor-pointer"
                >
                  {showFixedEditor ? 'Hide Fixed Login Setup' : 'Fixed Logins'}
                </button>
              </div>
            </div>

            {showFixedEditor && (
              <form
                onSubmit={handleSaveFixedPortalsAndAutoSync}
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-800"
              >
                <input
                  type="text"
                  value={fixedOltUser}
                  onChange={(e) => setFixedOltUser(e.target.value)}
                  placeholder="OLT Username (e.g. admin)"
                  className="rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 text-white placeholder:text-slate-500"
                />
                <input
                  type="password"
                  value={fixedOltPass}
                  onChange={(e) => setFixedOltPass(e.target.value)}
                  placeholder="OLT Password"
                  className="rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 text-white placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={fixedBillUser}
                  onChange={(e) => setFixedBillUser(e.target.value)}
                  placeholder="Billing Username"
                  className="rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 text-white placeholder:text-slate-500"
                />
                <input
                  type="password"
                  value={fixedBillPass}
                  onChange={(e) => setFixedBillPass(e.target.value)}
                  placeholder="Billing Password"
                  className="rounded-lg bg-[#080D1A] border border-slate-700/80 px-2.5 py-1.5 text-white placeholder:text-slate-500"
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
      </div>

      {/* ============================================================
          PORTAL 1: STANDALONE OLT PORTAL
         ============================================================ */}
      {activePortal === 'olt' && (
        <div className="space-y-4">
          {renderOltWebPane()}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* PON Ports Digital Matrix */}
            <div className="xl:col-span-4 rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">PON Ports ({ponPorts.length})</h3>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {ponPorts.filter((p) => p.status === 'Up').length}/{ponPorts.length} Active
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {ponPorts.slice(0, 8).map((p) => {
                  const lineOnus = onus.filter((o) => o.ponPortId === p.id);
                  const onlineLineOnus = lineOnus.filter((o) => o.status === 'Online').length;
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg bg-[#0A101F] border border-slate-800 px-3 py-2 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono font-semibold text-white">
                          {p.label} ({p.slotPort})
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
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

            {/* OLT Live ONU Table */}
            <div className="xl:col-span-8 rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      OLT ONU Optical Telemetry ({filteredOnus.length} ONUs)
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      OLT থেকে সিঙ্ক হওয়া ONU পাওয়ার, দৈর্ঘ্য ও MAC লাইন ডায়াগনস্টিকস
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={oltSearch}
                      onChange={(e) => setOltSearch(e.target.value)}
                      placeholder="Search ONU / MAC / PON..."
                      className="w-48 rounded-lg bg-[#0A101F] border border-slate-700/80 pl-8 pr-2.5 py-1.5 text-white placeholder:text-slate-500"
                    />
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setShowAddForm((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Line</span>
                    </button>
                  )}
                </div>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleSaveReading}
                  className="rounded-lg bg-[#0A101F] border border-slate-700/80 p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs"
                >
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">PON লাইন</label>
                    <select
                      value={newPon}
                      onChange={(e) => setNewPon(e.target.value)}
                      className="w-full rounded bg-[#080D1A] border border-slate-700/80 px-2 py-1.5 text-white"
                    >
                      {ponPorts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.slotPort})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ONU নাম / লাইন</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Bhola-Pop-1"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full rounded bg-[#080D1A] border border-slate-700/80 px-2 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Rx Power (dBm)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={newRx}
                      onChange={(e) => setNewRx(parseFloat(e.target.value) || 0)}
                      className="w-full rounded bg-[#080D1A] border border-slate-700/80 px-2 py-1.5 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Length (Meter)</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={newMeters}
                        onChange={(e) => setNewMeters(parseInt(e.target.value, 10) || 0)}
                        className="w-full rounded bg-[#080D1A] border border-slate-700/80 px-2 py-1.5 font-mono text-white"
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
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-2">OLT Line / ONU</th>
                      <th className="py-2 pr-2">Synced Customer</th>
                      <th className="py-2 pr-2 text-right">Rx (dBm)</th>
                      <th className="py-2 pr-2 text-right">Length (m)</th>
                      <th className="py-2 text-right">Audit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredOnus.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          কোনো ONU পাওয়া যায়নি। <strong>Sync All Portals</strong> বাটনে ক্লিক করে নতুন তথ্য আনুন।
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
                              <div className="flex items-center gap-1.5">
                                <Radio
                                  className={`w-3 h-3 shrink-0 ${
                                    onu.status === 'Online' ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                />
                                <span className="font-medium text-white truncate max-w-[160px]">
                                  {onu.name}
                                </span>
                              </div>
                              <div className="text-[10.5px] font-mono text-slate-400 tabular-nums pl-4 flex flex-wrap items-center gap-1">
                                <span>
                                  {onu.ponPortId}/ONU {onu.onuIndex} ·
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectLine?.(onu);
                                  }}
                                  className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                                >
                                  {onu.mac}
                                </button>
                                <span>· {onu.status}</span>
                              </div>
                            </td>
                            <td className="py-2 pr-2">
                              {cust ? (
                                <div>
                                  <div className="font-medium text-white">{cust.fullName}</div>
                                  <div className="text-[10.5px] font-mono text-slate-400">
                                    {cust.customerCode} · {cust.billingStatus}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-500">Unlinked</span>
                              )}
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
                              className="py-2 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => onOpenFiberAudit(onu.id)}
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

          <SnmpTelnetMergedPanel defaultOltIp="103.148.72.28" defaultExpanded={false} />
        </div>
      )}

      {/* ============================================================
          PORTAL 2: STANDALONE BILLING PORTAL
         ============================================================ */}
      {activePortal === 'billing' && (
        <div className="space-y-4">
          <BillingPortalSummaryCards
            summary={billingSummary}
            customers={customers}
            primaryCustomerUrl={primaryCustomerUrl}
            autoSyncEnabled={autoSyncConfig?.enabled}
            autoSyncIntervalSec={autoSyncConfig?.intervalSec}
            autoSyncing={autoSyncing}
            lastSyncedAt={autoSyncConfig?.lastSyncedAt}
            hideFinancials={!canViewFinancials}
            readOnly={readOnly}
            onTriggerSyncNow={readOnly ? undefined : onTriggerSyncNow}
            onFilterActive={() => setBillingStatusFilter('Active')}
            onFilterOnline={() => setBillingStatusFilter('Online')}
            onFilterDue={() => setBillingStatusFilter('Due')}
            onFilterSuspended={() => setBillingStatusFilter('Suspended')}
            onFilterAll={() => setBillingStatusFilter('All')}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-7">{renderBillingWebPane()}</div>

            {/* Synchronized Billing Customer Directory */}
            <div className="xl:col-span-5 rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Synced Billing Accounts ({filteredCustomers.length})
                  </h3>
                </div>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('customers')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline cursor-pointer"
                  >
                    <span>Full CRM</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative flex-1 min-w-[160px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={billingSearch}
                    onChange={(e) => setBillingSearch(e.target.value)}
                    placeholder="Search CID / Name / Phone..."
                    className="w-full rounded-lg bg-[#0A101F] border border-slate-700/80 pl-8 pr-2.5 py-1.5 text-white placeholder:text-slate-500"
                  />
                </div>
                <select
                  value={billingStatusFilter}
                  onChange={(e) =>
                    setBillingStatusFilter(
                      e.target.value as 'All' | 'Active' | 'Online' | 'Due' | 'Suspended'
                    )
                  }
                  className="rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-white"
                >
                  <option value="All">All Status</option>
                  <option value="Active">Active</option>
                  <option value="Online">Online</option>
                  <option value="Due">Expired / Due</option>
                  <option value="Suspended">Disabled</option>
                </select>
              </div>

              <div className="overflow-y-auto max-h-[430px] divide-y divide-slate-800/80">
                {filteredCustomers.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    কোনো বিলিং গ্রাহক পাওয়া যায়নি।
                  </div>
                ) : (
                  filteredCustomers.slice(0, 80).map((cust) => {
                    const linkedOnu = cust.linkedOnuId ? onuById.get(cust.linkedOnuId) : undefined;
                    return (
                      <div
                        key={cust.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">{cust.fullName}</div>
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                            {cust.customerCode} · {cust.phone}
                            {canViewFinancials ? ` · ৳${cust.monthlyFeeBdt}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              cust.billingStatus === 'Active'
                                ? 'text-emerald-300'
                                : cust.billingStatus === 'Due'
                                ? 'text-amber-300'
                                : 'text-rose-300'
                            }`}
                          >
                            {cust.billingStatus}
                          </span>
                          {linkedOnu && onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(linkedOnu)}
                              className="px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 font-mono text-[10.5px] cursor-pointer"
                            >
                              ONU
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          PORTAL 3: OPTICAL FIBER AUDITOR PORTAL
         ============================================================ */}
      {activePortal === 'auditor' && (
        <div className="relative overflow-hidden rounded-xl bg-[#0D1426] border border-cyan-500/40 p-4 sm:p-5 space-y-4">
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.auditor.topAccentBarClass}`} />
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <PortalBrandLogo portal="auditor" size="md" />
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Optical Fiber Auditor Portal (OTDR-5500 PRO Sync)
                </h2>
                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                  1490nm · {cableAuditReport.kpis.totalLinks} fiber links · Avg Excess Loss{' '}
                  {cableAuditReport.kpis.avgExcessLossDb.toFixed(2)} dB · Conflicts{' '}
                  {cableAuditReport.kpis.coreConflictCount}
                </p>
              </div>
            </div>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('cable-auditor')}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Cable className="w-3.5 h-3.5" />
                <span>Open Full Fiber Auditor Console</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0A101F] border border-emerald-500/30 p-3">
              <div className="text-[11px] text-slate-400">PASS Links</div>
              <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
                {cableAuditReport.kpis.passCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0A101F] border border-amber-500/30 p-3">
              <div className="text-[11px] text-slate-400">WARN Links</div>
              <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-0.5">
                {cableAuditReport.kpis.warnCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0A101F] border border-rose-500/30 p-3">
              <div className="text-[11px] text-slate-400">FAIL / LOS</div>
              <div className="text-2xl font-bold font-mono text-rose-300 tabular-nums mt-0.5">
                {cableAuditReport.kpis.failCount}
              </div>
            </div>
            <div className="rounded-xl bg-[#0A101F] border border-cyan-500/30 p-3">
              <div className="text-[11px] text-slate-400">Core Conflicts</div>
              <div className="text-2xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
                {cableAuditReport.kpis.coreConflictCount}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                  <th className="py-2 pr-2">ONU / Customer</th>
                  <th className="py-2 pr-2">PON · Core</th>
                  <th className="py-2 pr-2 text-right">Distance</th>
                  <th className="py-2 pr-2 text-right">Actual Loss</th>
                  <th className="py-2 pr-2 text-right">Rx Power</th>
                  <th className="py-2 pr-2 text-center">Grade</th>
                  <th className="py-2 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {cableAuditReport.links.slice(0, 25).map((link) => (
                  <tr key={link.id} className="hover:bg-white/[0.03]">
                    <td className="py-2 pr-2">
                      <div className="font-medium text-white">{link.onu.name}</div>
                      <div className="text-[10.5px] font-mono text-slate-400">
                        {link.customer?.fullName || link.onu.mac}
                      </div>
                    </td>
                    <td className="py-2 pr-2 font-mono text-slate-300 tabular-nums">
                      {link.cableTrace.ponPortId} · Core #{link.cableTrace.oltCoreNumber} (
                      {link.cableTrace.oltCoreColor.nameEn})
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-cyan-300 tabular-nums">
                      {link.distanceKm.toFixed(2)} km
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-slate-200 tabular-nums">
                      {link.actualTotalLossDb.toFixed(2)} dB
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-slate-200 tabular-nums">
                      {link.actualRxDbm !== null ? `${link.actualRxDbm.toFixed(2)} dBm` : 'LOS'}
                    </td>
                    <td className="py-2 pr-2 text-center font-mono font-bold">
                      <span
                        className={
                          link.verdict === 'FAIL'
                            ? 'text-rose-300'
                            : link.verdict === 'WARN'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }
                      >
                        {link.verdict}
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenFiberAudit(link.onu.id)}
                        className="px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 font-semibold cursor-pointer"
                      >
                        Audit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================
          PORTAL 4: COMPLAINT SYSTEM PORTAL
         ============================================================ */}
      {activePortal === 'complaints' && (
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-xl bg-[#0D1426] border border-amber-500/40 p-4 sm:p-5 space-y-4">
            <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.complaints.topAccentBarClass}`} />
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <PortalBrandLogo portal="complaints" size="md" />
                <div>
                  <h2 className="font-display text-sm sm:text-base font-bold text-white">
                    Complaint System & Fault Dispatch Portal
                  </h2>
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Open Tickets {openFieldTasks.length} · Resolved {resolvedFieldTasks.length} ·
                    OLT Alarms {unackAlarms.length} · Fiber Alerts {unackFiberAlerts.length} ·
                    Billing Web Tickets {billingSummary?.openTicketsCount ?? 0}
                  </p>
                </div>
              </div>

              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('field-staff')}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Open Field Complaint Hub</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Open Complaint / Work Orders */}
              <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white uppercase tracking-wide font-mono">
                    Active Customer Complaints & Work Orders ({openFieldTasks.length})
                  </h3>
                </div>
                {openFieldTasks.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    কোনো পেন্ডিং কমপ্লেইন বা ফিল্ড টিকেট নেই।
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto">
                    {openFieldTasks.map((task) => {
                      const onu = task.onuId ? onuById.get(task.onuId) : undefined;
                      return (
                        <div
                          key={task.id}
                          className="rounded-lg bg-[#080D1A] border border-slate-800 p-3 flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="font-semibold text-white truncate">{task.title}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {task.issueType} · {task.customerName || task.onuName || 'Line'} ·{' '}
                              {task.areaZone}
                            </div>
                            <div className="text-[10.5px] font-mono text-amber-300">
                              Priority: {task.priority.toUpperCase()} · Staff:{' '}
                              {task.assignedStaffName || 'Unassigned'}
                            </div>
                          </div>
                          {onu && onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(onu)}
                              className="px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-mono shrink-0 cursor-pointer"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Active Network & Optical Fault Alarms */}
              <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-white uppercase tracking-wide font-mono">
                  Live OLT & Optical Fiber Faults ({unackAlarms.length + unackFiberAlerts.length})
                </h3>
                {unackAlarms.length === 0 && unackFiberAlerts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    সকল OLT ও অপটিক্যাল লাইন স্বাভাবিক রয়েছে।
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto">
                    {unackFiberAlerts.slice(0, 10).map((alert) => (
                      <div
                        key={alert.id}
                        className="rounded-lg bg-[#080D1A] border border-rose-500/30 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-rose-300">{alert.onuName}</span>
                          <span className="font-mono text-[10.5px] text-rose-300 tabular-nums">
                            Drop -{alert.dropDbm.toFixed(1)} dB
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {alert.ponPortId} · {alert.onuMac} · {alert.reason}
                        </div>
                      </div>
                    ))}
                    {unackAlarms.slice(0, 10).map((alarm) => (
                      <div
                        key={alarm.id}
                        className="rounded-lg bg-[#080D1A] border border-amber-500/30 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-amber-300">{alarm.name}</span>
                          <span className="font-mono text-[10.5px] text-slate-400">
                            {alarm.level} · {alarm.time}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">{alarm.details}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          PORTAL 5: SFP OPTICAL TELEMETRY PORTAL
         ============================================================ */}
      {activePortal === 'sfp' && (
        <div className="relative overflow-hidden rounded-xl bg-[#0D1426] border border-teal-500/40 p-4 sm:p-5 space-y-4">
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.sfp.topAccentBarClass}`} />
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <PortalBrandLogo portal="sfp" size="md" />
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  SFP Optical Transceiver Telemetry Portal
                </h2>
                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {sfpPorts.filter((p) => p.status === 'Up').length}/{sfpPorts.length} Active Optical
                  Modules · DOM Laser Power / Temp / Bias
                </p>
              </div>
            </div>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('sfp-telemetry')}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Open Full SFP Digital Display</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {sfpPorts.map((port) => {
              const isUp = port.status === 'Up';
              const hot = port.temperatureC !== null && port.temperatureC >= 60;
              return (
                <div
                  key={port.id}
                  className="preserve-dark-surface rounded-xl bg-[#060C18] border border-slate-800 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-white truncate">
                        {port.alias || port.label} ({port.slotPort})
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 truncate">
                        {port.group} · {port.speed}
                      </div>
                    </div>
                    <span
                      className={`text-[10.5px] font-mono font-bold ${
                        isUp ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {port.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                    <div className="rounded-lg bg-[#0B1324] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-400">Tx Optical</div>
                      <div className="text-cyan-300 font-semibold">
                        {port.txPowerDbm !== null ? `${port.txPowerDbm.toFixed(2)} dBm` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0B1324] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-400">Rx Optical</div>
                      <div className="text-emerald-300 font-semibold">
                        {port.rxPowerDbm !== null ? `${port.rxPowerDbm.toFixed(2)} dBm` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0B1324] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-400">Temp</div>
                      <div className={hot ? 'text-amber-300 font-semibold' : 'text-slate-200'}>
                        {port.temperatureC !== null ? `${port.temperatureC.toFixed(1)} °C` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0B1324] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-400">Traffic</div>
                      <div className="text-sky-300">
                        {port.rxMbps.toFixed(0)}/{port.txMbps.toFixed(0)}M
                      </div>
                    </div>
                  </div>

                  {port.sfpInventory && (
                    <div className="text-[10px] font-mono text-slate-400 truncate border-t border-slate-800 pt-2">
                      {port.sfpInventory.vendor} · {port.sfpInventory.model} · S/N{' '}
                      {port.sfpInventory.serialNumber}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============================================================
          PORTAL 6: OTHER NETWORK & UTILITY PORTALS
         ============================================================ */}
      {activePortal === 'other' && (
        <div className="relative overflow-hidden rounded-xl bg-[#0D1426] border border-indigo-500/40 p-4 sm:p-5 space-y-4">
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${PORTAL_BRAND_THEMES.other.topAccentBarClass}`} />
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-800">
            <PortalBrandLogo portal="other" size="md" />
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold text-white">
                Other Network, Mapping & Utility Portals
              </h2>
              <p className="text-[11px] text-slate-400">
                টপোলজি, অপটিক্যাল ক্যাবল রুট, স্প্লিটার, ম্যাক ম্যাচিং, ক্লাউড ড্রাইভ ব্যাকআপ ও অন্যান্য টুলস
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {onOpenTopologyMap && (
              <button
                type="button"
                onClick={onOpenTopologyMap}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Network className="w-4 h-4 text-sky-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">Topology Map Portal</div>
                <div className="text-[11px] text-slate-400">
                  PON → Splitter → TJ Box → ONU পূর্ণ নেটওয়ার্ক টপোলজি
                </div>
              </button>
            )}

            {onOpenCableRoutes && (
              <button
                type="button"
                onClick={onOpenCableRoutes}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-emerald-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Cable className="w-4 h-4 text-emerald-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">Optical Cable Routes Portal</div>
                <div className="text-[11px] text-slate-400">
                  অফিস ও ফিল্ড ক্যাবল রুট, কোর কালার এবং টিজে ম্যাপ
                </div>
              </button>
            )}

            {onOpenSplitters && (
              <button
                type="button"
                onClick={onOpenSplitters}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-cyan-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <GitBranch className="w-4 h-4 text-cyan-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">Splitter Matrix Portal</div>
                <div className="text-[11px] text-slate-400">
                  ১:৮ / ১:১৬ স্প্লিটার পোর্ট ও ক্যাপাসিটি অডিট
                </div>
              </button>
            )}

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('mac-matching')}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <GitCompareArrows className="w-4 h-4 text-amber-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">MAC Matching Portal</div>
                <div className="text-[11px] text-slate-400">
                  OLT ONU MAC ও বিলিং গ্রাহকের অটো মেলানো
                </div>
              </button>
            )}

            {onOpenDriveBackup && (
              <button
                type="button"
                onClick={onOpenDriveBackup}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Cloud className="w-4 h-4 text-sky-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">Google Drive Backup Portal</div>
                <div className="text-[11px] text-slate-400">
                  সকল পোর্টাল ডেটা ও কনফিগ ক্লাউড ব্যাকআপ
                </div>
              </button>
            )}

            {onOpenWebLinks && (
              <button
                type="button"
                onClick={onOpenWebLinks}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-indigo-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Link2 className="w-4 h-4 text-indigo-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">App & Web Links Directory</div>
                <div className="text-[11px] text-slate-400">
                  রাউটার, বিলিং ও সাপোর্ট ওয়েব শর্টকাট
                </div>
              </button>
            )}

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('ai-intelligence')}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-violet-500/40 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Sparkles className="w-4 h-4 text-violet-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">AI Operations Portal</div>
                <div className="text-[11px] text-slate-400">
                  স্মার্ট ফল্ট রুট-কজ ও রিকমেন্ডেশন
                </div>
              </button>
            )}

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('maintenance')}
                className="rounded-xl bg-[#0A101F] hover:bg-slate-800/80 border border-slate-800 hover:border-slate-600 p-4 text-left space-y-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Settings className="w-4 h-4 text-slate-300" />
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="font-semibold text-white">System Maintenance Portal</div>
                <div className="text-[11px] text-slate-400">
                  রিবুট শিডিউল, সিসলগ ও স্ন্যাপশট রিস্টোর
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          OPTIONAL SPLIT COMPARE (OLT + BILLING SIDE-BY-SIDE)
         ============================================================ */}
      {activePortal === 'split' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {renderOltWebPane()}
          {renderBillingWebPane()}
        </div>
      )}
    </div>
  );
};
