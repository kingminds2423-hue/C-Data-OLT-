import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Gauge,
  Link2,
  MapPin,
  Network,
  Phone,
  Radio,
  Router,
  Search,
  Server,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  CustomerRouterConfig,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  SpeedTestResult,
} from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import { getPonTechTextClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';
import {
  buildCustomerLifetimeSpeedTestLink,
  computeCustomerSpeedDiagnostics,
  resolveCustomerExternalSpeedUrl,
} from '../utils/customerSpeedDiagnostics';
import { CustomerSpeedCheckGrid } from './CustomerSpeedCheckGrid';
import { CustomerSpeedTestModal } from './CustomerSpeedTestModal';
import { LiveCustomerSpeedometer } from './LiveCustomerSpeedometer';
import { RemoteRouterSetupModal } from './RemoteRouterSetupModal';

interface CustomerOltSearchPanelProps {
  systemInfo: OltSystemInfo;
  ports?: OltPort[];
  customers: CustomerProfile[];
  onus: OnuDevice[];
  primaryCustomerUrl: string;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFiberAudit?: (onuId: string) => void;
  onOpenCustomersTab?: () => void;
  onEditCustomer?: (customer: CustomerProfile) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onOpenRemoteRouter?: (customer: CustomerProfile, onu?: OnuDevice | null) => void;
  onSaveSpeedTestResult?: (result: SpeedTestResult) => void;
  onUpdateCustomerSpeedLink?: (
    customerCode: string,
    patch: { speedTestUrl?: string; autoSpeedTestEnabled?: boolean }
  ) => void;
  compactByDefault?: boolean;
  readOnly?: boolean;
}

interface UnifiedSearchResult {
  key: string;
  customer: CustomerProfile | null;
  onu: OnuDevice | null;
  displayName: string;
  codeOrId: string;
  phone: string;
  address: string;
}

export const CustomerOltSearchPanel: React.FC<CustomerOltSearchPanelProps> = ({
  systemInfo,
  ports = [],
  customers,
  onus,
  primaryCustomerUrl,
  onInspectLine,
  onOpenFiberAudit,
  onOpenCustomersTab,
  onEditCustomer,
  onUpdateCustomer,
  onOpenRemoteRouter,
  onSaveSpeedTestResult,
  onUpdateCustomerSpeedLink,
  compactByDefault = false,
  readOnly = false,
}) => {
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [speedCheckTick, setSpeedCheckTick] = useState(0);
  const [visualGraphOpen, setVisualGraphOpen] = useState(false);
  const [copiedSpeedLink, setCopiedSpeedLink] = useState(false);
  const [remoteRouterTarget, setRemoteRouterTarget] = useState<{
    customer: CustomerProfile;
    onu?: OnuDevice | null;
  } | null>(null);

  const customerOnuIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  const portById = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ports) map.set(p.id, p);
    return map;
  }, [ports]);

  // Unified directory: all customers + any registered ONUs not yet linked to a customer
  const allEntries = useMemo<UnifiedSearchResult[]>(() => {
    const entries: UnifiedSearchResult[] = customers.map((cust) => {
      const onu = customerOnuIndex.getOnuForCustomer(cust);
      return {
        key: `cust:${cust.id}`,
        customer: cust,
        onu,
        displayName: cust.fullName,
        codeOrId: cust.customerCode,
        phone: cust.phone,
        address: cust.address,
      };
    });

    for (const onu of onus) {
      if (!customerOnuIndex.getCustomerForOnu(onu)) {
        entries.push({
          key: `onu:${onu.id}`,
          customer: null,
          onu,
          displayName: onu.name,
          codeOrId: `${onu.ponPortId}/ONU ${onu.onuIndex}`,
          phone: 'Not Linked',
          address: onu.location,
        });
      }
    }

    return entries;
  }, [customers, onus, customerOnuIndex]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return compactByDefault ? [] : allEntries.slice(0, 6);
    }
    return allEntries
      .filter((entry) => {
        const c = entry.customer;
        const o = entry.onu;
        return (
          entry.displayName.toLowerCase().includes(q) ||
          entry.codeOrId.toLowerCase().includes(q) ||
          entry.phone.toLowerCase().includes(q) ||
          entry.address.toLowerCase().includes(q) ||
          (c?.areaZone.toLowerCase().includes(q) ?? false) ||
          (c?.packageName.toLowerCase().includes(q) ?? false) ||
          (c?.routerMac?.toLowerCase().includes(q) ?? false) ||
          (c?.sessionIp?.toLowerCase().includes(q) ?? false) ||
          (o?.name.toLowerCase().includes(q) ?? false) ||
          (o?.mac.toLowerCase().includes(q) ?? false) ||
          (o?.sn.toLowerCase().includes(q) ?? false) ||
          (o?.ip.toLowerCase().includes(q) ?? false) ||
          (o?.ponPortId.toLowerCase().includes(q) ?? false) ||
          (o?.location.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 12);
  }, [allEntries, query, compactByDefault]);

  const activeEntry = useMemo(() => {
    if (selectedKey) {
      const found = allEntries.find((e) => e.key === selectedKey);
      if (found) return found;
    }
    if (query.trim() && matches.length > 0) {
      return matches[0];
    }
    return null;
  }, [selectedKey, allEntries, query, matches]);

  const activeOnu = activeEntry?.onu || null;
  const activeCustomer = activeEntry?.customer || null;
  const activePonPort = activeOnu ? portById.get(activeOnu.ponPortId) || null : null;

  const customerDetailsUrl = useMemo(() => {
    if (activeCustomer?.portalUrl && activeCustomer.portalUrl.includes('icustomerdetails')) {
      return activeCustomer.portalUrl;
    }
    const numericId = activeCustomer?.customerCode.replace(/\D/g, '') || '320224';
    return `https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=${numericId}#`;
  }, [activeCustomer]);

  // Customer Speed Check (OLT vs Billing separated + Totally aggregate metrics)
  const speedDiagnostics = useMemo(() => {
    if (!activeEntry) return null;
    return computeCustomerSpeedDiagnostics(activeCustomer, activeOnu, speedCheckTick);
  }, [activeEntry, activeCustomer, activeOnu, speedCheckTick]);

  const fallbackModalCustomer: CustomerProfile | null = useMemo(() => {
    if (activeCustomer) return activeCustomer;
    if (!activeOnu) return null;
    return {
      id: `temp-${activeOnu.id}`,
      customerCode: `${activeOnu.ponPortId}/#${activeOnu.onuIndex}`,
      fullName: activeOnu.name,
      phone: 'N/A',
      address: activeOnu.location,
      areaZone: activeOnu.location,
      packageName: `${activeOnu.downLimitMbps || 40} Mbps Line`,
      monthlyFeeBdt: 0,
      billingStatus: activeOnu.status === 'Online' ? 'Active' : 'Suspended',
      portalUrl: primaryCustomerUrl,
      linkedOnuId: activeOnu.id,
      installationDate: new Date().toISOString().slice(0, 10),
    };
  }, [activeCustomer, activeOnu, primaryCustomerUrl]);

  return (
    <div className="rounded-xl bg-[#181242] border border-[#342A78] p-4 sm:p-5 space-y-3.5 shadow-lg">
      {/* Header + Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm sm:text-[15px] font-semibold text-white">
              Customer + OLT Live Search (কাস্টমার সার্চ করলে সাথে OLT তথ্য দেখাবে)
            </h2>
          </div>
          <p className="text-[11.5px] text-[#9E97C8] mt-0.5">
            গ্রাহকের নাম, ID (`DIP-1001`), মোবাইল নম্বর, ঠিকানা, বা ONU MAC / SN লিখে সার্চ করুন ({customers.length} Customers · {onus.length} ONUs)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedKey(null);
              }}
              placeholder="Search Name, ID, Phone, MAC, SN..."
              className="w-full sm:w-72 md:w-80 rounded-lg bg-[#110C2E] border border-cyan-500/45 pl-9 pr-8 py-2 text-xs text-white placeholder:text-[#7F77AE] focus:outline-none focus:border-cyan-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedKey(null);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onOpenCustomersTab && (
            <button
              type="button"
              onClick={onOpenCustomersTab}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              <span>All Customers ({customers.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Matching Customer / ONU Chips */}
      {matches.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#9E97C8] mr-1">
            {query.trim() ? `Results (${matches.length}):` : 'Quick Pick:'}
          </span>
          {matches.map((item) => {
            const isSelected = activeEntry?.key === item.key;
            const isOnline = item.customer
              ? item.customer.billingStatus !== 'Suspended' &&
                item.customer.connectionStatus !== 'Offline' &&
                (item.onu
                  ? item.onu.status === 'Online' && item.onu.active
                  : item.customer.connectionStatus === 'Online' ||
                    item.customer.billingStatus === 'Active')
              : item.onu?.status === 'Online';
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelectedKey(item.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-cyan-500/25 border-cyan-400 text-white font-semibold'
                    : 'bg-[#110C2E] border-[#2E2569] text-[#C4BEE8] hover:border-cyan-400/50 hover:text-white'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                <span>{item.displayName}</span>
                <span className="font-mono text-[10.5px] text-cyan-300">
                  ({item.customer ? item.customer.customerCode : item.codeOrId})
                </span>
                {item.onu && (
                  <span className="font-mono text-[10.5px] text-[#9E97C8]">
                    · {item.onu.ponPortId}/{item.onu.onuIndex}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {query.trim() && matches.length === 0 && (
        <div className="rounded-lg bg-[#110C2E] border border-[#2D2468] px-4 py-3 text-xs text-[#9E97C8]">
          “<span className="text-white font-medium">{query}</span>” নামে কোনো কাস্টমার বা ONU পাওয়া যায়নি। নতুন কাস্টমার যুক্ত করতে{' '}
          {onOpenCustomersTab ? (
            <button
              type="button"
              onClick={onOpenCustomersTab}
              className="text-cyan-300 underline cursor-pointer"
            >
              Customers ট্যাবে যান
            </button>
          ) : (
            'উপরের Add Customer বাটন চাপুন'
          )}
          ।
        </div>
      )}

      {/* Combined Customer + OLT Information Detail Card */}
      {activeEntry && (
        <div className="rounded-xl bg-[#110C2E] border border-cyan-500/40 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#251E58]">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span className="text-xs sm:text-sm font-semibold text-white">
                {activeEntry.displayName}
              </span>
              {activeCustomer && (
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/30">
                  {activeCustomer.customerCode}
                </span>
              )}
              {activeOnu && (
                <span
                  className={`font-mono text-[11px] px-2 py-0.5 rounded font-semibold ${
                    activeOnu.status === 'Online'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                  }`}
                >
                  OLT {activeOnu.ponPortId} / ONU {activeOnu.onuIndex} · {activeOnu.status}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
              <a
                href={customerDetailsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white font-medium"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Bhola.net Details</span>
              </a>
              <a
                href={activeCustomer?.portalUrl || primaryCustomerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394]"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Customers Web</span>
              </a>
              {activeCustomer && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          buildCustomerLifetimeSpeedTestLink(activeCustomer)
                        );
                        setCopiedSpeedLink(true);
                        setTimeout(() => setCopiedSpeedLink(false), 2000);
                      } catch {
                        // ignore
                      }
                    }}
                    title="Copy customer's permanent Lifetime Auto Speed Test Link"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-white font-medium cursor-pointer"
                  >
                    {copiedSpeedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSpeedLink ? 'Copied Speed Link' : 'Lifetime Speed Link'}</span>
                  </button>
                  <a
                    href={resolveCustomerExternalSpeedUrl(activeCustomer)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-600 text-white font-medium"
                  >
                    <Gauge className="w-3 h-3" />
                    <span>nPerf Speed Test</span>
                  </a>
                </>
              )}
              {fallbackModalCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenRemoteRouter) {
                      onOpenRemoteRouter(fallbackModalCustomer, activeOnu);
                    } else {
                      setRemoteRouterTarget({ customer: fallbackModalCustomer, onu: activeOnu });
                    }
                  }}
                  title="Remote Router Login & Setup (দূর থেকে কাস্টমারের রাউটারে লগইন ও সেট-আপ)"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600/90 hover:bg-sky-500 text-white font-semibold cursor-pointer"
                >
                  <Router className="w-3 h-3" />
                  <span>রিমোট রাউটার</span>
                </button>
              )}
              {activeCustomer && onEditCustomer && (
                <button
                  type="button"
                  onClick={() => onEditCustomer(activeCustomer)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600/80 hover:bg-violet-500 text-white font-medium cursor-pointer"
                >
                  <Link2 className="w-3 h-3" />
                  <span>Edit / Link ONU</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedKey(null);
                  setQuery('');
                }}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                title="Close card"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Video-Style Live Customer Telemetry: Circular Speedometer, Download, Upload, Ping, Internet Loss & Optical Power */}
          <LiveCustomerSpeedometer
            customer={activeCustomer}
            onu={activeOnu}
            autoStartKey={activeEntry.key}
            autoStart={true}
            variant="inline"
            onTestComplete={onSaveSpeedTestResult}
            onInspectLine={onInspectLine}
            onOpenFullModal={fallbackModalCustomer ? () => setVisualGraphOpen(true) : undefined}
          />

          {/* Side-by-Side: Left = Customer Information | Right = OLT Information */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            {/* Customer Information Box */}
            <div className="lg:col-span-5 rounded-xl bg-[#181242] border border-[#2C2366] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#251E58] pb-2">
                <div className="flex items-center gap-1.5 font-semibold text-violet-300">
                  <User className="w-3.5 h-3.5" />
                  <span>Customer Information (গ্রাহকের তথ্য)</span>
                </div>
                {activeCustomer && (() => {
                  const custOnline =
                    activeCustomer.billingStatus !== 'Suspended' &&
                    activeCustomer.connectionStatus !== 'Offline' &&
                    (activeOnu
                      ? activeOnu.status === 'Online' && activeOnu.active
                      : activeCustomer.connectionStatus === 'Online' ||
                        activeCustomer.billingStatus === 'Active');
                  return (
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      <span className={custOnline ? 'text-emerald-400' : 'text-rose-400'}>
                        {custOnline
                          ? 'Online'
                          : `Offline (${activeOnu && activeOnu.status !== 'Online' ? activeOnu.status : activeCustomer.billingStatus})`}
                      </span>
                      <span
                        className={
                          activeCustomer.billingStatus === 'Active'
                            ? 'text-cyan-300'
                            : activeCustomer.billingStatus === 'Due'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }
                      >
                        · {activeCustomer.billingStatus}
                      </span>
                    </div>
                  );
                })()}
              </div>

              {activeCustomer ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[10.5px] text-[#9E97C8]">Name</div>
                      <div className="font-semibold text-white">{activeCustomer.fullName}</div>
                    </div>
                    <div>
                      <div className="text-[10.5px] text-[#9E97C8]">Customer / PPPoE ID</div>
                      <div className="font-mono text-cyan-300">{activeCustomer.customerCode}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[10.5px] text-[#9E97C8]">Mobile / Phone</div>
                      <a
                        href={`tel:${activeCustomer.phone}`}
                        className="inline-flex items-center gap-1 font-mono text-emerald-300 hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{activeCustomer.phone}</span>
                      </a>
                    </div>
                    <div>
                      <div className="text-[10.5px] text-[#9E97C8]">Package & Bill</div>
                      <div className="text-white font-medium">
                        {activeCustomer.packageName}{' '}
                        <span className="font-mono text-amber-300">
                          (৳{activeCustomer.monthlyFeeBdt})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10.5px] text-[#9E97C8]">Installation Address & Area</div>
                    <div className="flex items-start gap-1 text-slate-200 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
                      <span>
                        {activeCustomer.address} ({activeCustomer.areaZone})
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-[#9E97C8]">
                    <div>
                      Installed: {activeCustomer.installationDate}
                      {activeCustomer.expiryDate ? ` · Exp: ${activeCustomer.expiryDate}` : ''}
                    </div>
                    {activeCustomer.routerMac && (
                      <div className="font-mono text-violet-300 truncate">
                        Router MAC:{' '}
                        {activeOnu && onInspectLine ? (
                          <button
                            type="button"
                            onClick={() => onInspectLine(activeOnu)}
                            className="underline hover:text-white cursor-pointer"
                          >
                            {activeCustomer.routerMac}
                          </button>
                        ) : (
                          activeCustomer.routerMac
                        )}
                      </div>
                    )}
                    {activeCustomer.sessionIp && (
                      <div className="font-mono text-cyan-300 truncate">
                        IP: {activeCustomer.sessionIp}
                        {activeCustomer.sessionDuration ? ` (${activeCustomer.sessionDuration})` : ''}
                      </div>
                    )}
                    {activeCustomer.notes && (
                      <div className="text-amber-300 truncate" title={activeCustomer.notes}>
                        Note: {activeCustomer.notes}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-4 text-[#9E97C8] space-y-2">
                  <div className="flex items-center gap-1.5 text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>এই ONU-র সাথে এখনো কোনো কাস্টমার প্রোফাইল লিংক করা হয়নি।</span>
                  </div>
                  <div className="text-[11px]">
                    ONU Location: <span className="text-white">{activeOnu?.location}</span>
                  </div>
                  {onOpenCustomersTab && (
                    <button
                      type="button"
                      onClick={onOpenCustomersTab}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Assign Customer to This ONU</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* OLT Information Box */}
            <div className="lg:col-span-7 rounded-xl bg-[#181242] border border-[#2C2366] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#251E58] pb-2">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <Server className="w-3.5 h-3.5" />
                  <span>
                    OLT INFORMATION — {systemInfo.model} ({systemInfo.mgmtIp})
                  </span>
                </div>
                {activeOnu && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300">
                    {activeOnu.status === 'Online' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    <span>
                      {activeOnu.ponPortId} · ONU #{activeOnu.onuIndex} · VLAN {activeOnu.vlanId}
                    </span>
                  </span>
                )}
              </div>

              {activeOnu ? (
                <div className="space-y-3">
                  {/* Row 1: Identity & Port */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-2">
                      <div className="text-[10px] text-[#9E97C8] font-sans">PON Port / ONU</div>
                      <div className="text-white font-semibold mt-0.5">
                        {activeOnu.ponPortId} / #{activeOnu.onuIndex}
                      </div>
                      {(() => {
                        const tech = resolveOnuPonTechnology(activeOnu);
                        return (
                          <div className={`text-[10px] ${getPonTechTextClass(tech)}`}>
                            {tech}
                            {activePonPort ? ` · ${activePonPort.speed}` : ''}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-2">
                      <div className="text-[10px] text-[#9E97C8] font-sans">MAC Address (চাপুন)</div>
                      {onInspectLine ? (
                        <button
                          type="button"
                          onClick={() => onInspectLine(activeOnu)}
                          title="MAC চাপুন: Length, Power, Ping, Down/Up, TJ Power, Fiber ও Splitter সমস্যা দেখুন"
                          className="text-cyan-300 hover:text-cyan-200 underline font-semibold mt-0.5 truncate block w-full text-left cursor-pointer"
                        >
                          {activeOnu.mac}
                        </button>
                      ) : (
                        <div className="text-cyan-300 font-semibold mt-0.5 truncate" title={activeOnu.mac}>
                          {activeOnu.mac}
                        </div>
                      )}
                      <div className="text-[10px] text-[#9E97C8] truncate">SN: {activeOnu.sn}</div>
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-2">
                      <div className="text-[10px] text-[#9E97C8] font-sans">ONU Rx / Tx Power</div>
                      <div
                        className={`font-semibold mt-0.5 tabular-nums ${
                          activeOnu.rxPowerDbm === null || activeOnu.rxPowerDbm < -25
                            ? 'text-rose-400'
                            : 'text-emerald-300'
                        }`}
                      >
                        {activeOnu.rxPowerDbm !== null
                          ? `${activeOnu.rxPowerDbm.toFixed(2)} dBm`
                          : 'LOS'}
                      </div>
                      <div className="text-[10px] text-slate-300 tabular-nums">
                        TX: {activeOnu.txPowerDbm !== null ? `${activeOnu.txPowerDbm} dBm` : '--'}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-2">
                      <div className="text-[10px] text-[#9E97C8] font-sans">Length / Splitter / TJ</div>
                      <div className="text-white font-semibold mt-0.5 tabular-nums">
                        {Math.round(activeOnu.distanceKm * 1000).toLocaleString()} m
                      </div>
                      <div className="text-[10px] text-amber-300">
                        Split {activeOnu.splitterRatio} · {activeOnu.tjCount} TJ Box
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Live Rate, OLT Rx, Model, IP, Errors */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] font-mono">
                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#9E97C8] font-sans">Live Down / Up</div>
                      <div className="flex items-center gap-1 mt-0.5 tabular-nums">
                        <span className="inline-flex items-center text-violet-300">
                          <ArrowDown className="w-3 h-3" />
                          {activeOnu.rxMbps.toFixed(1)}
                        </span>
                        <span className="text-[#6F669E]">/</span>
                        <span className="inline-flex items-center text-cyan-300">
                          <ArrowUp className="w-3 h-3" />
                          {activeOnu.txMbps.toFixed(1)} Mbps
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#9E97C8] font-sans">OLT Rx / Model</div>
                      <div className="text-slate-200 mt-0.5 tabular-nums">
                        {activeOnu.oltRxPowerDbm !== null ? `${activeOnu.oltRxPowerDbm} dBm` : '--'} ·{' '}
                        {activeOnu.model}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#9E97C8] font-sans">ONU IP / Profile</div>
                      <div className="text-slate-200 mt-0.5 truncate">
                        {activeOnu.ip} · {activeOnu.lineProfile}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#110C2E] border border-[#2A2166] px-2.5 py-1.5">
                      <div className="text-[10px] text-[#9E97C8] font-sans">Uptime / CRC / Loss</div>
                      <div className="text-slate-200 mt-0.5 tabular-nums">
                        {activeOnu.uptime} · CRC {activeOnu.crcErrors} · {activeOnu.packetLossPct}%
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Action Buttons for OLT Line Inspection */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2 text-[11px] text-[#9E97C8]">
                      <Cpu className="w-3.5 h-3.5 text-violet-400" />
                      <span>
                        Temp:{' '}
                        <strong className="font-mono text-white">
                          {activeOnu.temperatureC !== null ? `${activeOnu.temperatureC}°C` : '--'}
                        </strong>
                        {activeOnu.voltageV !== null && activeOnu.voltageV !== undefined && (
                          <>
                            {' '}
                            · <strong className="font-mono text-white">{activeOnu.voltageV}V</strong>
                          </>
                        )}
                        {activeOnu.biasMa !== null && activeOnu.biasMa !== undefined && (
                          <>
                            {' '}
                            · <strong className="font-mono text-white">{activeOnu.biasMa}mA</strong>
                          </>
                        )}
                        {activeOnu.status !== 'Online' && activeOnu.offlineReason && (
                          <>
                            {' '}
                            · Reason:{' '}
                            <strong className="font-mono text-amber-300">
                              {activeOnu.offlineReason}
                            </strong>
                          </>
                        )}{' '}
                        · LAN:{' '}
                        <strong className="font-mono text-white">
                          {activeOnu.lanPorts.map((lp) => `P${lp.port}:${lp.link}(${lp.speed})`).join(', ')}
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onInspectLine && (
                        <button
                          type="button"
                          onClick={() => onInspectLine(activeOnu)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                        >
                          <Network className="w-3.5 h-3.5" />
                          <span>Line Faults (RX / TJ / Splitter)</span>
                        </button>
                      )}
                      {onOpenFiberAudit && (
                        <button
                          type="button"
                          onClick={() => onOpenFiberAudit(activeOnu.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                        >
                          <Activity className="w-3.5 h-3.5" />
                          <span>MAC Fiber Audit</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-5 text-center text-[#9E97C8] space-y-2">
                  <Radio className="w-5 h-5 text-amber-400 mx-auto" />
                  <div>এই কাস্টমারের সাথে কোনো OLT ONU এখনো লিংক করা নেই।</div>
                  {activeCustomer && onEditCustomer && (
                    <button
                      type="button"
                      onClick={() => onEditCustomer(activeCustomer)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 font-semibold cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Link Registered ONU Now</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Customer Speed Check System: OLT & Billing Separated + Totally Summary */}
          {speedDiagnostics && (
            <CustomerSpeedCheckGrid
              diagnostics={speedDiagnostics}
              customer={activeCustomer}
              onu={activeOnu}
              onReCheck={() => setSpeedCheckTick((t) => t + 1)}
              onOpenVisualGraph={
                fallbackModalCustomer ? () => setVisualGraphOpen(true) : undefined
              }
            />
          )}
        </div>
      )}

      {/* Full Visual Recharts Speed Test Modal */}
      {visualGraphOpen && fallbackModalCustomer && (
        <CustomerSpeedTestModal
          customer={fallbackModalCustomer}
          linkedOnu={activeOnu || undefined}
          onSaveResult={onSaveSpeedTestResult}
          onInspectLine={onInspectLine}
          onUpdateCustomerSpeedLink={onUpdateCustomerSpeedLink}
          onClose={() => setVisualGraphOpen(false)}
        />
      )}

      {/* Remote Router Login & Setup Modal (when used standalone without parent handler) */}
      {remoteRouterTarget && (
        <RemoteRouterSetupModal
          customer={remoteRouterTarget.customer}
          linkedOnu={remoteRouterTarget.onu}
          readOnly={readOnly}
          onSaveRouterConfig={(customerId: string, config: CustomerRouterConfig) => {
            if (!customerId.startsWith('temp-')) {
              onUpdateCustomer?.(customerId, { remoteRouter: config });
            }
          }}
          onClose={() => setRemoteRouterTarget(null)}
        />
      )}
    </div>
  );
};
