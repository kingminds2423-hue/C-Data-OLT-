import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitCompareArrows,
  Link2,
  MapPin,
  RefreshCw,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AutoSyncConfig, CustomerProfile, OnuDevice } from '../types/olt';
import { normalizeOnuLocation } from './OnuGeographicOverlay';

interface MacMatchingViewProps {
  onus: OnuDevice[];
  customers: CustomerProfile[];
  autoSyncConfig?: AutoSyncConfig;
  autoSyncing?: boolean;
  onTriggerSyncNow?: () => void;
  onResolveMismatch: (onuId: string, customerId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenSyncModal?: () => void;
  readOnly?: boolean;
}

function normalizeMacHex(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

interface MacMatchEntry {
  onu: OnuDevice;
  matched: boolean;
  matchMethod:
    | 'Router MAC Match'
    | 'Linked Customer'
    | 'MAC & Linked'
    | 'Billing MAC Match'
    | 'Unmatched';
  matchedMac?: string;
  customer: CustomerProfile | null;
  area: string;
}

export const MacMatchingView: React.FC<MacMatchingViewProps> = ({
  onus,
  customers,
  autoSyncConfig,
  autoSyncing = false,
  onTriggerSyncNow,
  onResolveMismatch,
  onInspectLine,
  onOpenSyncModal,
  readOnly = false,
}) => {
  const [matchFilter, setMatchFilter] = useState<'All' | 'Matched' | 'Unmatched'>('All');
  const [areaFilter, setAreaFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState<number>(60);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>(() =>
    new Date().toLocaleTimeString()
  );

  // Resolve Mismatch modal state
  const [resolvingEntry, setResolvingEntry] = useState<MacMatchEntry | null>(null);
  const [customerModalSearch, setCustomerModalSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');

  const nextRefreshTsRef = useRef<number>(Date.now() + 60_000);
  const autoSyncEnabledRef = useRef<boolean>(Boolean(autoSyncConfig?.enabled));
  const onTriggerSyncNowRef = useRef(onTriggerSyncNow);

  useEffect(() => {
    autoSyncEnabledRef.current = Boolean(autoSyncConfig?.enabled);
  }, [autoSyncConfig?.enabled]);

  useEffect(() => {
    onTriggerSyncNowRef.current = onTriggerSyncNow;
  }, [onTriggerSyncNow]);

  // 1-minute (60s) auto-update interval (triggers sync outside state updaters)
  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.ceil((nextRefreshTsRef.current - Date.now()) / 1000);
      if (remaining <= 0) {
        nextRefreshTsRef.current = Date.now() + 60_000;
        setSecondsUntilRefresh(60);
        setLastRefreshedAt(new Date().toLocaleTimeString());
        if (autoSyncEnabledRef.current && onTriggerSyncNowRef.current) {
          onTriggerSyncNowRef.current();
        }
      } else {
        setSecondsUntilRefresh(remaining);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleManualRefresh = () => {
    nextRefreshTsRef.current = Date.now() + 60_000;
    setSecondsUntilRefresh(60);
    setLastRefreshedAt(new Date().toLocaleTimeString());
    if (onTriggerSyncNow && (autoSyncConfig?.enabled || autoSyncConfig?.billingUrl)) {
      onTriggerSyncNow();
    }
  };

  // Compute live MAC matching state from App.tsx onus & customers
  const { entries, matchedList, unmatchedList, unlinkedCustomers } = useMemo(() => {
    const byLinkedOnuId = new Map<string, CustomerProfile>();
    const byRouterMac = new Map<string, CustomerProfile>();
    const linkedCustomerIds = new Set<string>();

    for (const c of customers) {
      if (c.linkedOnuId) {
        byLinkedOnuId.set(c.linkedOnuId, c);
      }
      const hex = normalizeMacHex(c.routerMac);
      if (hex.length >= 12) {
        byRouterMac.set(hex, c);
      }
    }

    const list: MacMatchEntry[] = onus.map((onu) => {
      const linked = byLinkedOnuId.get(onu.id) || null;
      const onuHex = normalizeMacHex(onu.mac);
      const macCustomer = onuHex.length >= 12 ? byRouterMac.get(onuHex) || null : null;

      let clientMacCustomer: CustomerProfile | null = null;
      let matchedClientMac: string | undefined;
      if (Array.isArray(onu.clientMacs)) {
        for (const cm of onu.clientMacs) {
          const cmHex = normalizeMacHex(cm);
          if (cmHex.length >= 12) {
            const found = byRouterMac.get(cmHex);
            if (found) {
              clientMacCustomer = found;
              matchedClientMac = cm;
              break;
            }
          }
        }
      }

      const macMatchedCustomer = macCustomer || clientMacCustomer;
      const resolvedCustomer = linked || macMatchedCustomer;
      if (resolvedCustomer) {
        linkedCustomerIds.add(resolvedCustomer.id);
      }

      let matchMethod: MacMatchEntry['matchMethod'] = 'Unmatched';
      if (linked && macMatchedCustomer && linked.id === macMatchedCustomer.id) {
        matchMethod = 'MAC & Linked';
      } else if (macCustomer) {
        matchMethod = 'Billing MAC Match';
      } else if (clientMacCustomer) {
        matchMethod = 'Router MAC Match';
      } else if (linked) {
        matchMethod = 'Linked Customer';
      }

      return {
        onu,
        matched: Boolean(resolvedCustomer),
        matchMethod,
        matchedMac: matchedClientMac || (macCustomer ? onu.mac : undefined),
        customer: resolvedCustomer,
        area: normalizeOnuLocation(onu.location || resolvedCustomer?.areaZone || 'Unknown Area'),
      };
    });

    const matchedOnly = list.filter((e) => e.matched);
    const unmatchedOnly = list.filter((e) => !e.matched);
    const unlinkedCust = customers.filter((c) => !c.linkedOnuId && !linkedCustomerIds.has(c.id));

    return {
      entries: list,
      matchedList: matchedOnly,
      unmatchedList: unmatchedOnly,
      unlinkedCustomers: unlinkedCust,
    };
  }, [onus, customers]);

  const matchRatePct = useMemo(
    () => (entries.length > 0 ? Math.round((matchedList.length / entries.length) * 100) : 0),
    [entries.length, matchedList.length]
  );

  // Side-by-side Chart 1: Matched ONU-Billing MACs by PON Port
  const matchedChartData = useMemo(() => {
    const ponIds = Array.from(
      new Set(['PON1', 'PON2', 'PON3', 'PON4', ...entries.map((e) => e.onu.ponPortId)])
    ).sort();

    return ponIds.map((pon) => {
      const items = matchedList.filter((e) => e.onu.ponPortId === pon);
      const onlineMatched = items.filter((e) => e.onu.status === 'Online').length;
      const offlineMatched = items.length - onlineMatched;
      const macVerified = items.filter(
        (e) =>
          e.matchMethod === 'MAC & Linked' ||
          e.matchMethod === 'Billing MAC Match' ||
          e.matchMethod === 'Router MAC Match'
      ).length;
      return {
        pon,
        onlineMatched,
        offlineMatched,
        macVerified,
        totalMatched: items.length,
      };
    });
  }, [entries, matchedList]);

  // Side-by-side Chart 2: Unmatched ONUs by PON Port & Status
  const unmatchedChartData = useMemo(() => {
    const ponIds = Array.from(
      new Set(['PON1', 'PON2', 'PON3', 'PON4', ...entries.map((e) => e.onu.ponPortId)])
    ).sort();

    return ponIds.map((pon) => {
      const items = unmatchedList.filter((e) => e.onu.ponPortId === pon);
      const onlineUnmatched = items.filter((e) => e.onu.status === 'Online').length;
      const faultOrOffline = items.length - onlineUnmatched;
      return {
        pon,
        onlineUnmatched,
        faultOrOffline,
        totalUnmatched: items.length,
      };
    });
  }, [entries, unmatchedList]);

  // Small Bar Chart: Mismatches grouped by Area / Location
  const areaMismatchData = useMemo(() => {
    const areaMap = new Map<string, { area: string; mismatches: number; onlineMismatches: number }>();
    for (const item of unmatchedList) {
      const cur = areaMap.get(item.area) || { area: item.area, mismatches: 0, onlineMismatches: 0 };
      cur.mismatches += 1;
      if (item.onu.status === 'Online') cur.onlineMismatches += 1;
      areaMap.set(item.area, cur);
    }
    return Array.from(areaMap.values())
      .sort((a, b) => b.mismatches - a.mismatches)
      .slice(0, 8);
  }, [unmatchedList]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qHex = /^[a-f0-9:.\-\s]+$/i.test(q) ? normalizeMacHex(q) : '';
    return entries.filter((item) => {
      if (matchFilter === 'Matched' && !item.matched) return false;
      if (matchFilter === 'Unmatched' && item.matched) return false;
      if (areaFilter && item.area !== areaFilter) return false;
      if (!q) return true;
      const onuMacHex = normalizeMacHex(item.onu.mac);
      const routerMacHex = normalizeMacHex(item.customer?.routerMac);
      const clientMacHit = (item.onu.clientMacs ?? []).some(
        (cm) =>
          cm.toLowerCase().includes(q) ||
          (qHex.length >= 2 && normalizeMacHex(cm).includes(qHex))
      );
      return (
        item.onu.name.toLowerCase().includes(q) ||
        item.onu.mac.toLowerCase().includes(q) ||
        (qHex.length >= 2 && onuMacHex.includes(qHex)) ||
        clientMacHit ||
        item.onu.sn.toLowerCase().includes(q) ||
        item.onu.ponPortId.toLowerCase().includes(q) ||
        item.area.toLowerCase().includes(q) ||
        (item.customer?.customerCode.toLowerCase().includes(q) ?? false) ||
        (item.customer?.fullName.toLowerCase().includes(q) ?? false) ||
        (item.customer?.phone.toLowerCase().includes(q) ?? false) ||
        (item.customer?.packageName.toLowerCase().includes(q) ?? false) ||
        (item.customer?.routerMac?.toLowerCase().includes(q) ?? false) ||
        (qHex.length >= 2 && routerMacHex.includes(qHex))
      );
    });
  }, [entries, matchFilter, areaFilter, searchQuery]);

  // Modal candidate billing customers sorted with unlinked customers first
  const modalCandidateCustomers = useMemo(() => {
    const q = customerModalSearch.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (!q) return true;
      return (
        c.customerCode.toLowerCase().includes(q) ||
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.areaZone.toLowerCase().includes(q) ||
        (c.routerMac?.toLowerCase().includes(q) ?? false)
      );
    });
    return [...list].sort((a, b) => {
      const aUnlinked = a.linkedOnuId ? 1 : 0;
      const bUnlinked = b.linkedOnuId ? 1 : 0;
      if (aUnlinked !== bUnlinked) return aUnlinked - bUnlinked;
      return a.customerCode.localeCompare(b.customerCode);
    });
  }, [customers, customerModalSearch]);

  const openResolveModal = (entry: MacMatchEntry) => {
    if (readOnly) return;
    setResolvingEntry(entry);
    setCustomerModalSearch('');
    const bestUnlinked = unlinkedCustomers[0]?.id || customers[0]?.id || '';
    setSelectedCustomerId(entry.customer?.id || bestUnlinked);
  };

  const handleConfirmResolve = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !resolvingEntry || !selectedCustomerId) return;
    onResolveMismatch(resolvingEntry.onu.id, selectedCustomerId);
    setResolvingEntry(null);
  };

  return (
    <div className="space-y-4">
      {/* Top Summary Count Card + 1-Minute Auto-Update Bar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <GitCompareArrows className="w-5 h-5 text-cyan-400" />
              <h2 className="text-base font-semibold text-white">
                Billing App Link ↔ OLT ONU MAC Matching Dashboard
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              বিলিং পোর্টাল থেকে প্রাপ্ত কাস্টমার এবং OLT পোর্টালের ONU MAC ম্যাচ ও আনম্যাচ লাইভ বিশ্লেষণ (প্রতি ১ মিনিটে অটো আপডেট)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#110C2E] border border-cyan-500/35 font-mono text-cyan-200 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              <span>Auto-update: {secondsUntilRefresh}s</span>
              <span className="text-[#7E76AC]">· Last: {lastRefreshedAt}</span>
            </div>

            {!readOnly && (
              <button
                type="button"
                onClick={handleManualRefresh}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                <span>{autoSyncing ? 'Syncing...' : 'Sync & Update Now'}</span>
              </button>
            )}

            {!readOnly && onOpenSyncModal && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-slate-200 cursor-pointer"
              >
                Portal Sync Setup
              </button>
            )}

            {readOnly && (
              <span className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 font-semibold">
                Read-Only Search
              </span>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-[#110C2E] border border-[#2C2468] p-3.5">
            <div className="text-[11px] text-[#9E97C8]">Total OLT ONUs</div>
            <div className="text-2xl font-bold font-mono text-white tabular-nums mt-1">
              {entries.length}
            </div>
            <div className="text-[11px] font-mono text-cyan-300 mt-0.5 tabular-nums">
              {customers.length} Billing Records
            </div>
          </div>

          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-emerald-200">
              <span>Matched ONUs (MAC / Linked)</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
              {matchedList.length}
            </div>
            <div className="text-[11px] font-mono text-emerald-200/80 mt-0.5 tabular-nums">
              {matchRatePct}% Matched
            </div>
          </div>

          <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-rose-200">
              <span>Unmatched ONUs</span>
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-rose-300 tabular-nums mt-1">
              {unmatchedList.length}
            </div>
            <div className="text-[11px] font-mono text-rose-200/80 mt-0.5 tabular-nums">
              {entries.length > 0 ? 100 - matchRatePct : 0}% Needs Resolution
            </div>
          </div>

          <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-amber-200">
              <span>Unlinked Billing Accounts</span>
              <Unlink className="w-4 h-4 text-amber-300" />
            </div>
            <div className="text-2xl font-bold font-mono text-amber-300 tabular-nums mt-1">
              {unlinkedCustomers.length}
            </div>
            <div className="text-[11px] font-mono text-amber-200/80 mt-0.5">
              Ready to link with ONU SN
            </div>
          </div>
        </div>
      </div>

      {/* Two Side-by-Side Recharts Charts: Matched vs Unmatched */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Matched ONU-Billing MAC Addresses */}
        <div className="rounded-xl bg-[#181242] border border-emerald-500/30 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">
                  Matched ONU ↔ Billing MAC Status
                </h3>
              </div>
              <p className="text-[11px] text-[#9E97C8] mt-0.5">
                যাদের বিলিং ম্যাক বা আইডি OLT ONU-র সাথে মেলে ({matchedList.length} ONUs)
              </p>
            </div>
            <span className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-400/35 font-mono text-xs font-semibold text-emerald-300 tabular-nums">
              {matchedList.length} Matched
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={matchedChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2C2366" />
                <XAxis dataKey="pon" stroke="#9E97C8" tick={{ fill: '#C4BEE8', fontSize: 11 }} />
                <YAxis stroke="#9E97C8" tick={{ fill: '#C4BEE8', fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#110C2E',
                    borderColor: '#3B3085',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="onlineMatched"
                  name="Online Matched"
                  stackId="a"
                  fill="#10B981"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="offlineMatched"
                  name="Offline Matched"
                  stackId="a"
                  fill="#22D3EE"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Unmatched ONUs */}
        <div className="rounded-xl bg-[#181242] border border-rose-500/30 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-semibold text-white">
                  Unmatched ONU ↔ Billing Discrepancies
                </h3>
              </div>
              <p className="text-[11px] text-[#9E97C8] mt-0.5">
                যাদের বিলিং পোর্টালের সাথে ম্যাক বা কাস্টমার কোড মেলেনি ({unmatchedList.length} ONUs)
              </p>
            </div>
            <span className="px-2.5 py-1 rounded bg-rose-500/15 border border-rose-400/35 font-mono text-xs font-semibold text-rose-300 tabular-nums">
              {unmatchedList.length} Unmatched
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={unmatchedChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2C2366" />
                <XAxis dataKey="pon" stroke="#9E97C8" tick={{ fill: '#C4BEE8', fontSize: 11 }} />
                <YAxis stroke="#9E97C8" tick={{ fill: '#C4BEE8', fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#110C2E',
                    borderColor: '#3B3085',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="onlineUnmatched"
                  name="Active / Online Unmatched"
                  stackId="b"
                  fill="#F59E0B"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="faultOrOffline"
                  name="Offline / LOS Unmatched"
                  stackId="b"
                  fill="#F43F5E"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Small Bar Chart: Mismatches Grouped by Area / Location */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-amber-300" />
              <h3 className="text-sm font-semibold text-white">
                Mismatch Distribution by Area / Location
              </h3>
            </div>
            <p className="text-[11px] text-[#9E97C8] mt-0.5">
              কোন এলাকায় সবচেয়ে বেশি বিলিং মিসম্যাচ রয়েছে তা দেখুন (বারে ক্লিক করলে নিচের টেবিল ফিল্টার হবে)
            </p>
          </div>
          {areaFilter && (
            <button
              type="button"
              onClick={() => setAreaFilter(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/45 text-xs text-amber-200 cursor-pointer"
            >
              <span>Area: {areaFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {areaMismatchData.length === 0 ? (
          <div className="py-6 text-center text-xs text-emerald-300 bg-[#110C2E] rounded-lg border border-[#28205C]">
            Zero area discrepancies — all OLT ONUs are matched with billing records.
          </div>
        ) : (
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={areaMismatchData}
                margin={{ top: 8, right: 16, left: -12, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#2C2366" />
                <XAxis
                  dataKey="area"
                  stroke="#9E97C8"
                  tick={{ fill: '#C4BEE8', fontSize: 11 }}
                />
                <YAxis
                  stroke="#9E97C8"
                  tick={{ fill: '#C4BEE8', fontSize: 11 }}
                  allowDecimals={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#110C2E',
                    borderColor: '#3B3085',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                    color: '#F8FAFC',
                  }}
                />
                <Bar
                  dataKey="mismatches"
                  name="Unmatched ONUs"
                  radius={[4, 4, 0, 0]}
                  onClick={(_entry, index) => {
                    const clickedArea = areaMismatchData[index]?.area;
                    if (typeof clickedArea === 'string') {
                      setAreaFilter((prev) => (prev === clickedArea ? null : clickedArea));
                      setMatchFilter('Unmatched');
                    }
                  }}
                  className="cursor-pointer"
                >
                  {areaMismatchData.map((row) => (
                    <Cell
                      key={row.area}
                      fill={areaFilter === row.area ? '#22D3EE' : '#F59E0B'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Filter Dropdown + ONU MAC Matching Table */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden">
        <div className="p-4 border-b border-[#2D2468] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label htmlFor="mac-match-filter" className="text-[#9E97C8] font-medium">
              Show Status:
            </label>
            <select
              id="mac-match-filter"
              value={matchFilter}
              onChange={(e) =>
                setMatchFilter(e.target.value as 'All' | 'Matched' | 'Unmatched')
              }
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 font-medium text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="All">All ONUs ({entries.length})</option>
              <option value="Matched">Matched Only ({matchedList.length})</option>
              <option value="Unmatched">Unmatched Only ({unmatchedList.length})</option>
            </select>

            <span className="font-mono text-[#9E97C8] tabular-nums">
              Showing {filteredEntries.length} records
            </span>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="mac-matching-search"
              type="text"
              aria-label="Filter ONU table by serial number, MAC address, or customer name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by serial (SN), MAC, or customer name..."
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-8 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search filter"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[#8A82BA] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] bg-[#140E38] text-[#B5AFDA]">
                <th className="py-3 px-4 whitespace-nowrap">Match Status</th>
                <th className="py-3 px-4 whitespace-nowrap">OLT ONU & MAC</th>
                <th className="py-3 px-4 whitespace-nowrap">সদস্য নাম্বার (ID)</th>
                <th className="py-3 px-4 whitespace-nowrap">সদস্য নাম (Name)</th>
                <th className="py-3 px-4 whitespace-nowrap">মোবাইল নাম্বার (Mobile)</th>
                <th className="py-3 px-4 whitespace-nowrap">প্যাকেজ (Package)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58]">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#9E97C8] space-y-2">
                    <div>No ONUs match the current search or MAC matching filter.</div>
                    {(searchQuery || areaFilter || matchFilter !== 'All') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setAreaFilter(null);
                          setMatchFilter('All');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] text-xs cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredEntries.map((item) => (
                  <tr key={item.onu.id} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {item.matched ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Matched</span>
                          </span>
                          <div className="text-[10.5px] text-[#9E97C8] mt-0.5">
                            {item.matchMethod}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-400/40 text-rose-300 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Unmatched</span>
                          </span>
                          <div className="text-[10.5px] text-amber-300/90 mt-0.5">
                            Billing link missing
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-white">{item.onu.name}</span>
                        <span className="font-mono text-[10.5px] text-cyan-300 tabular-nums">
                          ({item.onu.ponPortId}/ONU {item.onu.onuIndex})
                        </span>
                        <span
                          className={`text-[10.5px] font-semibold ${
                            item.onu.status === 'Online' ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          · {item.onu.status}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-cyan-300 font-semibold tabular-nums mt-0.5">
                        ONU MAC: {item.onu.mac}
                      </div>
                      {item.onu.clientMacs && item.onu.clientMacs.length > 0 && (
                        <div className="font-mono text-[10.5px] text-emerald-300 tabular-nums">
                          Router FDB MAC: {item.onu.clientMacs.join(', ')}
                        </div>
                      )}
                      <div className="font-mono text-[10px] text-[#9E97C8]">
                        SN: {item.onu.sn} · {item.area}
                      </div>
                    </td>

                    <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums">
                      {item.customer ? (
                        <div>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-semibold">
                            {item.customer.customerCode}
                          </span>
                          {item.customer.routerMac && (
                            <div className="text-[10px] text-cyan-300 mt-1">
                              MAC: {item.customer.routerMac}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#8D85BA] italic">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-4">
                      {item.customer ? (
                        <div>
                          <div className="font-medium text-white">{item.customer.fullName}</div>
                          <div className="text-[10.5px] text-[#9E97C8]">{item.customer.areaZone}</div>
                        </div>
                      ) : (
                        <span className="text-[#8D85BA] italic">
                          No linked billing member
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums">
                      {item.customer ? (
                        <span className="text-slate-100">{item.customer.phone || '—'}</span>
                      ) : (
                        <span className="text-[#8D85BA]">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {item.customer ? (
                        <div>
                          <div className="font-medium text-violet-200">
                            {item.customer.packageName}
                          </div>
                          <div className="font-mono text-[10.5px] text-[#9E97C8] tabular-nums">
                            ৳{item.customer.monthlyFeeBdt} · {item.customer.billingStatus}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#8D85BA]">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                      {!item.matched ? (
                        readOnly ? (
                          <span className="text-[11px] font-mono text-[#9E97C8]">
                            Unlinked (Read-Only)
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openResolveModal(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Resolve Mismatch</span>
                          </button>
                        )
                      ) : (
                        <>
                          {onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(item.onu)}
                              className="px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer"
                            >
                              Inspect Line
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => openResolveModal(item)}
                              className="px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                            >
                              Re-link
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Resolve Mismatch Modal */}
      {resolvingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-amber-300" />
                  <h3 className="text-sm sm:text-base font-semibold text-white">
                    Resolve MAC / Customer Mismatch
                  </h3>
                </div>
                <p className="text-xs text-[#9E97C8] mt-0.5">
                  OLT ONU সিরিয়াল নম্বর ও ম্যাক অ্যাড্রেস একটি বিলিং কাস্টমার কোডের সাথে যুক্ত করুন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResolvingEntry(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmResolve} className="p-5 space-y-4 text-xs">
              {/* Target ONU Info */}
              <div className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{resolvingEntry.onu.name}</span>
                  <span className="font-mono text-cyan-300">
                    {resolvingEntry.onu.ponPortId} / ONU {resolvingEntry.onu.onuIndex}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-[#C4BEE8]">
                  <div>
                    Serial (SN): <strong className="text-white">{resolvingEntry.onu.sn}</strong>
                  </div>
                  <div>
                    ONU MAC: <strong className="text-cyan-300">{resolvingEntry.onu.mac}</strong>
                  </div>
                </div>
                {resolvingEntry.onu.clientMacs && resolvingEntry.onu.clientMacs.length > 0 && (
                  <div className="font-mono text-[11px] text-emerald-300">
                    Router FDB MAC:{' '}
                    <strong>{resolvingEntry.onu.clientMacs.join(', ')}</strong>
                  </div>
                )}
                <div className="text-[11px] text-[#9E97C8]">
                  Area: <span className="text-amber-200">{resolvingEntry.area}</span>
                </div>
              </div>

              {/* Search & Select Billing Customer Code */}
              <div className="space-y-2">
                <label className="block text-[#B5AFDA] font-medium">
                  Select Billing Customer Code to Re-link
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerModalSearch}
                    onChange={(e) => setCustomerModalSearch(e.target.value)}
                    placeholder="Search customer code, name, phone, area, router MAC..."
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-2 text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#251E58]">
                  {modalCandidateCustomers.length === 0 ? (
                    <div className="p-4 text-center text-[#9E97C8]">
                      No billing customer profiles found. Sync Billing Web first or add a customer.
                    </div>
                  ) : (
                    modalCandidateCustomers.map((cust) => {
                      const isSelected = selectedCustomerId === cust.id;
                      const alreadyLinked =
                        cust.linkedOnuId && cust.linkedOnuId !== resolvingEntry.onu.id;
                      return (
                        <label
                          key={cust.id}
                          className={`flex items-start justify-between gap-2 p-2.5 cursor-pointer transition-colors ${
                            isSelected ? 'bg-cyan-500/15' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="radio"
                              name="billingCustomerLink"
                              checked={isSelected}
                              onChange={() => setSelectedCustomerId(cust.id)}
                              className="mt-0.5 accent-cyan-400"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-white truncate">
                                <span className="font-mono text-cyan-300 font-semibold">
                                  {cust.customerCode}
                                </span>{' '}
                                — {cust.fullName}
                              </div>
                              <div className="font-mono text-[10.5px] text-[#9E97C8] truncate">
                                {cust.areaZone} · {cust.phone}
                                {cust.routerMac ? ` · MAC ${cust.routerMac}` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] shrink-0 ${
                              alreadyLinked
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {alreadyLinked ? 'Re-assign' : 'Unlinked'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2D2468]">
                <button
                  type="button"
                  onClick={() => setResolvingEntry(null)}
                  className="px-3.5 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedCustomerId}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link ONU SN to Customer</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
