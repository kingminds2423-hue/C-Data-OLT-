import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  GitBranch,
  MapPin,
  Palette,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  FiberCableCoreCount,
  FiberCoreHop,
  OltPort,
  OnuDevice,
  OnuFiberRouteConfig,
} from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import {
  CustomerOpticalCableTrace,
  FIBER_CABLE_CORE_OPTIONS,
  TIA_FIBER_COLORS,
  buildCustomerOpticalCableTrace,
  getConfiguredPonCableCoreCount,
  getFiberColor,
} from '../utils/fiberCoreMap';
import { WhatsAppFaultShareButton } from './WhatsAppFaultShareButton';
import { OfficeOpticalCableBoard } from './OfficeOpticalCableBoard';

interface OpticalCableRouteDirectoryProps {
  onus: OnuDevice[];
  ponPorts: OltPort[];
  customers?: CustomerProfile[];
  onUpdateOnu?: (onuId: string, patch: Partial<OnuDevice>) => void;
  onChangePonCableCores?: (ponPortId: string, cores: FiberCableCoreCount) => void;
  onApplyAllPonCableCores?: (cores: FiberCableCoreCount) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  onViewRouteOnMap?: (routeKey: string) => void;
  onOpenSplitters?: () => void;
}

const ColorCoreBadge: React.FC<{
  coreNumber: number;
  labelPrefix?: string;
  compact?: boolean;
}> = ({ coreNumber, labelPrefix, compact = false }) => {
  const c = getFiberColor(coreNumber);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border bg-[#0E0A28] font-medium whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
      style={{ borderColor: `${c.borderHex}66` }}
    >
      <span
        className="w-3 h-3 rounded-full shrink-0 border"
        style={{
          backgroundColor: c.hex,
          borderColor: c.isLight ? '#475569' : '#FFFFFF88',
        }}
      />
      <span className="font-mono text-slate-200 tabular-nums">
        {labelPrefix ? `${labelPrefix} ` : ''}#{c.number}
      </span>
      <span className="text-slate-100">
        {c.nameBn} ({c.nameEn})
      </span>
    </span>
  );
};

export const OpticalCableRouteDirectory: React.FC<OpticalCableRouteDirectoryProps> = ({
  onus,
  ponPorts,
  customers = [],
  onUpdateOnu,
  onChangePonCableCores,
  onApplyAllPonCableCores,
  onInspectLine,
  onOpenAuditForOnu,
  onViewRouteOnMap,
  onOpenSplitters,
}) => {
  const [cableViewMode, setCableViewMode] = useState<'office-diagram' | 'customer-list'>(
    'office-diagram'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Problems' | 'Critical' | 'Warning' | 'Healthy'>('All');
  const [colorFilter, setColorFilter] = useState<string>('All');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showColorLegend, setShowColorLegend] = useState(false);

  // Route & Core Editor modal state
  const [editingTrace, setEditingTrace] = useState<CustomerOpticalCableTrace | null>(null);
  const [draftCableCores, setDraftCableCores] = useState<FiberCableCoreCount>(4);
  const [draftFeederArea, setDraftFeederArea] = useState('');
  const [draftPrimaryTj, setDraftPrimaryTj] = useState('');
  const [draftCableType, setDraftCableType] = useState('');
  const [draftTubeCore, setDraftTubeCore] = useState(1);
  const [draftHops, setDraftHops] = useState<FiberCoreHop[]>([]);

  const customerOnuIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  const portMap = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ponPorts) map.set(p.id, p);
    return map;
  }, [ponPorts]);

  const allTraces = useMemo(() => {
    return onus.map((onu) => {
      const cust = customerOnuIndex.getCustomerForOnu(onu);
      const port = portMap.get(onu.ponPortId) || null;
      return {
        onu,
        customer: cust,
        trace: buildCustomerOpticalCableTrace(onu, port, cust),
      };
    });
  }, [onus, customerOnuIndex, portMap]);

  const activeCoreCapacity = useMemo(() => {
    if (ponFilter !== 'All') {
      return getConfiguredPonCableCoreCount(portMap.get(ponFilter), ponFilter);
    }
    const ponOnly = ponPorts.filter((p) => p.group === 'PON');
    const source = ponOnly.length > 0 ? ponOnly : ponPorts;
    if (source.length === 0) return 4;
    return Math.max(
      ...source.map((p) => getConfiguredPonCableCoreCount(p, p.id))
    );
  }, [ponFilter, ponPorts, portMap]);

  const visibleLegendColors = useMemo(() => {
    const count = Math.min(12, Math.max(2, activeCoreCapacity));
    return TIA_FIBER_COLORS.slice(0, count);
  }, [activeCoreCapacity]);

  const stats = useMemo(() => {
    let healthy = 0;
    let critical = 0;
    let warning = 0;
    const tjNames = new Set<string>();
    for (const item of allTraces) {
      if (item.trace.faultSeverity === 'Healthy') healthy += 1;
      else if (item.trace.faultSeverity === 'Critical') critical += 1;
      else warning += 1;
      for (const h of item.trace.hops) tjNames.add(h.tjBoxName);
    }
    return {
      total: allTraces.length,
      healthy,
      faulty: critical + warning,
      critical,
      warning,
      uniqueTjCount: tjNames.size,
    };
  }, [allTraces]);

  const filteredTraces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTraces.filter(({ onu, customer, trace }) => {
      if (ponFilter !== 'All' && onu.ponPortId !== ponFilter) return false;
      if (statusFilter === 'Problems' && trace.faultSeverity === 'Healthy') return false;
      if (statusFilter === 'Critical' && trace.faultSeverity !== 'Critical') return false;
      if (statusFilter === 'Warning' && trace.faultSeverity !== 'Warning') return false;
      if (statusFilter === 'Healthy' && trace.faultSeverity !== 'Healthy') return false;

      if (colorFilter !== 'All') {
        const targetNum = Number(colorFilter);
        const matchesColor =
          trace.dropCoreNumber === targetNum ||
          trace.oltCoreNumber === targetNum ||
          trace.tubeNumber === targetNum ||
          trace.hops.some((h) => h.fromCoreNumber === targetNum || h.toCoreNumber === targetNum);
        if (!matchesColor) return false;
      }

      if (!q) return true;
      const haystack = [
        trace.customerName,
        trace.customerCode,
        trace.onuName,
        trace.phone,
        trace.whereLineRuns,
        trace.feederArea,
        trace.feederTjName,
        trace.colorSummaryBn,
        trace.coreToCoreSummary,
        trace.faultLocationBn,
        trace.faultReasonBn,
        onu.ponPortId,
        onu.mac,
        onu.sn,
        customer?.sessionIp || '',
        customer?.routerMac || '',
        ...trace.hops.map(
          (h) =>
            `${h.tjBoxName} ${h.cableSpec} ${h.fromColor.nameBn} ${h.fromColor.nameEn} ${h.toColor.nameBn} ${h.toColor.nameEn}`
        ),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allTraces, ponFilter, statusFilter, colorFilter, searchQuery]);

  const toggleExpand = (onuId: string) => {
    setExpandedIds((prev) => ({ ...prev, [onuId]: !prev[onuId] }));
  };

  const openEditor = (trace: CustomerOpticalCableTrace) => {
    setEditingTrace(trace);
    setDraftCableCores(trace.cableCoreCount);
    setDraftFeederArea(trace.feederArea);
    setDraftPrimaryTj(trace.feederTjName);
    setDraftCableType(trace.cableType);
    setDraftTubeCore(trace.tubeNumber);
    setDraftHops(
      trace.hops.map((h) => ({
        id: h.id,
        segmentLabel: h.segmentLabel,
        fromLocation: h.fromLocation,
        tjBoxName: h.tjBoxName,
        cableSpec: h.cableSpec,
        fromCoreNumber: h.fromCoreNumber,
        toCoreNumber: h.toCoreNumber,
        distanceMeters: h.distanceMeters,
        note: h.noteBn,
      }))
    );
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrace || !onUpdateOnu) return;
    const maxAllowed = Math.max(2, draftCableCores);
    const cleanHops = draftHops.map((h, idx) => ({
      ...h,
      segmentLabel: h.segmentLabel.trim() || `হপ ${idx + 1}`,
      tjBoxName: h.tjBoxName.trim() || `TJ-${idx + 1}`,
      cableSpec: h.cableSpec.trim() || `${draftCableCores}F Fiber`,
      fromCoreNumber: Math.max(1, Math.min(maxAllowed, Number(h.fromCoreNumber) || 1)),
      toCoreNumber: Math.max(1, Math.min(maxAllowed, Number(h.toCoreNumber) || 1)),
    }));
    const fiberRoute: OnuFiberRouteConfig = {
      cableCoreCount: draftCableCores,
      feederArea: draftFeederArea.trim(),
      primaryTjName: draftPrimaryTj.trim() || cleanHops[cleanHops.length - 1]?.tjBoxName || 'TJ-1',
      cableType: draftCableType.trim(),
      tubeColorNumber: draftTubeCore,
      hops: cleanHops,
      updatedAt: new Date().toLocaleTimeString(),
    };
    onUpdateOnu(editingTrace.onuId, { fiberRoute });
    setEditingTrace(null);
  };

  const handleAddDraftHop = () => {
    const prev = draftHops[draftHops.length - 1];
    const nextIdx = draftHops.length + 1;
    setDraftHops((list) => [
      ...list,
      {
        id: `hop-${Date.now()}-${nextIdx}`,
        segmentLabel: prev ? `TJ-${nextIdx - 1} → TJ-${nextIdx}` : 'OLT → TJ-1',
        fromLocation: prev ? prev.tjBoxName : `OLT ${editingTrace?.ponPortId || 'PON1'}`,
        tjBoxName: `TJ-${nextIdx} (নতুন বক্স)`,
        cableSpec: '2F FTTH Drop',
        fromCoreNumber: prev ? prev.toCoreNumber : 1,
        toCoreNumber: prev ? prev.toCoreNumber : 1,
        distanceMeters: (prev?.distanceMeters || 400) + 250,
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* Header + Summary KPIs */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Cable className="w-5 h-5 text-cyan-400" />
              <span>গ্রাহক অনুযায়ী অপটিক্যাল ক্যাবল, টিজি (TJ) ও কালার কোর রুট ডিরেক্টরি</span>
            </h2>
            <p className="text-xs text-[#A59ED2] mt-0.5">
              কোন গ্রাহকের লাইন কোন পথে চলে, কোন TJ বক্স থেকে এসেছে, কোন কালার কোরে ও কোন কোর থেকে কোন কোরে স্প্লাইস হয়েছে এবং কোথায় কী সমস্যা হয়েছে তার সম্পূর্ণ তালিকা।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 rounded-lg bg-[#110C2E] border border-[#2B2261] text-xs">
              <button
                type="button"
                onClick={() => setCableViewMode('office-diagram')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  cableViewMode === 'office-diagram'
                    ? 'bg-cyan-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                অফিস ক্যাবল ও কোর ম্যাপ (ছবির মতন)
              </button>
              <button
                type="button"
                onClick={() => setCableViewMode('customer-list')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  cableViewMode === 'customer-list'
                    ? 'bg-violet-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                গ্রাহক রুট তালিকা ({stats.total})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowColorLegend((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#110C2E] border border-[#322975] text-xs font-medium text-cyan-200 hover:border-cyan-400/60 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-cyan-400" />
              <span>{showColorLegend ? `${activeCoreCapacity}-কালার কোড লুকান` : `TIA-598 কালার কোড (${activeCoreCapacity}F)`}</span>
            </button>
          </div>
        </div>

        {/* Optional TIA-598-A Fiber Color Reference */}
        {showColorLegend && (
          <div className="rounded-xl bg-[#100B2C] border border-[#2C2366] p-3">
            <div className="text-[11px] font-semibold text-cyan-300 mb-2">
              আন্তর্জাতিক অপটিক্যাল ফাইবার কালার কোড (১ থেকে {visibleLegendColors.length} নং কোর · {activeCoreCapacity} কোর ক্যাবল)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {visibleLegendColors.map((c) => (
                <div
                  key={c.number}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#16103B] border border-[#292061] text-xs"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 border"
                    style={{
                      backgroundColor: c.hex,
                      borderColor: c.isLight ? '#475569' : '#FFFFFF88',
                    }}
                  />
                  <span className="font-mono text-slate-300 tabular-nums">#{c.number}</span>
                  <span className="text-white font-medium truncate">
                    {c.nameBn} ({c.nameEn})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] px-3.5 py-2.5">
            <div className="text-[11px] text-[#9E97C8]">মোট অপটিক্যাল লাইন / গ্রাহক</div>
            <div className="text-xl font-bold font-mono text-white tabular-nums mt-0.5">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl bg-[#110C2E] border border-emerald-500/30 px-3.5 py-2.5">
            <div className="text-[11px] text-emerald-300/80">স্বাভাবিক সচল লাইন</div>
            <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-0.5">
              {stats.healthy}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter((prev) => (prev === 'Problems' ? 'All' : 'Problems'))}
            className={`text-left rounded-xl px-3.5 py-2.5 border transition-colors cursor-pointer ${
              statusFilter === 'Problems'
                ? 'bg-rose-500/20 border-rose-400/70'
                : 'bg-[#110C2E] border-rose-500/35 hover:border-rose-400/60'
            }`}
          >
            <div className="text-[11px] text-rose-300">সমস্যা চিহ্নিত লাইন (ফিল্টার করতে ক্লিক)</div>
            <div className="text-xl font-bold font-mono text-rose-400 tabular-nums mt-0.5">
              {stats.faulty}{' '}
              <span className="text-xs font-normal text-amber-300">
                ({stats.critical} জরুরি · {stats.warning} সতর্কতা)
              </span>
            </div>
          </button>
          <div className="rounded-xl bg-[#110C2E] border border-cyan-500/30 px-3.5 py-2.5">
            <div className="text-[11px] text-cyan-300/80">মোট ব্যবহৃত TJ জয়েন্ট নোড</div>
            <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
              {stats.uniqueTjCount}
            </div>
          </div>
        </div>

        {cableViewMode === 'customer-list' && (
          <>
            {/* Search & Filter Toolbar */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-[#8E86BE] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="খুঁজুন: কাস্টমারের নাম, কোড, এলাকা, TJ বক্স, বা কালার (যেমন: নীল/Blue)..."
                  className="w-full rounded-lg bg-[#110C2E] border border-[#322975] pl-9 pr-3 py-2 text-xs text-white placeholder-[#7D75AE] focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={ponFilter}
                  onChange={(e) => setPonFilter(e.target.value)}
                  aria-label="PON Port Filter"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#322975] px-2.5 py-2 text-xs text-white"
                >
                  <option value="All">সব PON পোর্ট ({onus.length})</option>
                  {ponPorts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({onus.filter((o) => o.ponPortId === p.id).length})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'All' | 'Problems' | 'Critical' | 'Warning' | 'Healthy')
                  }
                  aria-label="Fault Status Filter"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#322975] px-2.5 py-2 text-xs text-white"
                >
                  <option value="All">সব অবস্থা (All)</option>
                  <option value="Problems">সমস্যা আছে ({stats.faulty})</option>
                  <option value="Critical">জরুরি কাট / LOS ({stats.critical})</option>
                  <option value="Warning">দুর্বল / সতর্কতা ({stats.warning})</option>
                  <option value="Healthy">স্বাভাবিক ({stats.healthy})</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  value={colorFilter}
                  onChange={(e) => setColorFilter(e.target.value)}
                  aria-label="Fiber Color Filter"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#322975] px-2.5 py-2 text-xs text-white"
                >
                  <option value="All">সব কালার কোর ({activeCoreCapacity} কোর)</option>
                  {visibleLegendColors.map((c) => (
                    <option key={c.number} value={String(c.number)}>
                      কোর #{c.number} — {c.nameBn} ({c.nameEn})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
      </div>

      {cableViewMode === 'office-diagram' ? (
        <OfficeOpticalCableBoard
          ponPorts={ponPorts}
          traces={allTraces}
          onChangePonCableCores={onChangePonCableCores}
          onApplyAllPonCableCores={onApplyAllPonCableCores}
          onEditTrace={onUpdateOnu ? openEditor : undefined}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={onOpenAuditForOnu}
          onOpenSplitters={onOpenSplitters}
        />
      ) : (
        <>
          {/* Results Count */}
          <div className="flex items-center justify-between px-1 text-xs text-[#A59ED2]">
            <span>
              দেখানো হচ্ছে <strong className="text-white font-mono">{filteredTraces.length}</strong> টি গ্রাহকের অপটিক্যাল ক্যাবল ও কোর রুট
            </span>
            {(searchQuery || ponFilter !== 'All' || statusFilter !== 'All' || colorFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPonFilter('All');
                  setStatusFilter('All');
                  setColorFilter('All');
                }}
                className="text-cyan-300 hover:underline cursor-pointer"
              >
                সব ফিল্টার রিসেট করুন
              </button>
            )}
          </div>

          {/* Customer-Wise Optical Route Cards */}
          {filteredTraces.length === 0 ? (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-8 text-center text-xs text-[#9E97C8]">
              আপনার খোঁজার শর্ত অনুযায়ী কোনো গ্রাহক বা অপটিক্যাল কোর পাওয়া যায়নি।
            </div>
          ) : (
        <div className="space-y-3">
          {filteredTraces.map(({ onu, customer, trace }) => {
            const isExpanded = Boolean(expandedIds[onu.id]);
            const faultBorderClass =
              trace.faultSeverity === 'Critical'
                ? 'border-rose-500/55 bg-[#1B1240]'
                : trace.faultSeverity === 'Warning'
                ? 'border-amber-500/45 bg-[#191342]'
                : 'border-[#2C2366] bg-[#181242]';

            const faultBannerClass =
              trace.faultSeverity === 'Critical'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-100'
                : trace.faultSeverity === 'Warning'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-100'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200';

            return (
              <div
                key={onu.id}
                className={`rounded-xl border transition-colors overflow-hidden ${faultBorderClass}`}
              >
                {/* Main Customer Summary Row */}
                <div className="p-4 space-y-3">
                  {/* Top Header Line: Customer Name + Code + PON/Rx + Actions */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-white">
                          {trace.customerName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#100B2C] border border-[#322975] font-mono text-[11px] text-cyan-300">
                          {trace.customerCode}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#100B2C] border border-[#2E2569] font-mono text-[11px] text-[#B8B1DF]">
                          {onu.ponPortId} · ONU #{onu.onuIndex} ({trace.onuName})
                        </span>
                        {trace.isCustomRoute && (
                          <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-[10.5px] font-medium text-violet-200">
                            কাস্টম কোর ম্যাপ
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#9E97C8] font-mono">
                        <span>SN: {onu.sn}</span>
                        <span>MAC: {onu.mac}</span>
                        {trace.phone && <span>মোবাইল: {trace.phone}</span>}
                        <span>স্প্লিটার: {onu.splitterRatio}</span>
                        <span>মোট দূরত্ব: {trace.opticalAnalysis.cableLengthMeters}m</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div
                        className={`px-2.5 py-1 rounded-lg border font-mono text-xs tabular-nums font-semibold ${
                          onu.status === 'LOS' || onu.status === 'Offline'
                            ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                            : onu.rxPowerDbm !== null && onu.rxPowerDbm < -25
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                            : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                        }`}
                      >
                        {onu.status} · {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'NO RX'}
                      </div>

                      {onViewRouteOnMap && (
                        <button
                          type="button"
                          onClick={() => onViewRouteOnMap(`${onu.ponPortId}::${trace.feederArea}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#110C2E] border border-[#352C7A] hover:border-amber-400/60 text-xs text-amber-200 cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5 text-amber-300" />
                          <span>ম্যাপে রুট</span>
                        </button>
                      )}

                      {onUpdateOnu && (
                        <button
                          type="button"
                          onClick={() => openEditor(trace)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#110C2E] border border-[#352C7A] hover:border-cyan-400/60 text-xs text-cyan-200 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>রুট/কোর এডিট</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleExpand(onu.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600/80 hover:bg-violet-500 text-white text-xs font-medium cursor-pointer"
                      >
                        <span>{isExpanded ? 'সংক্ষিপ্ত' : 'বিস্তারিত হপ'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Structured 4-Column Quick Answer Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 text-xs">
                    {/* 1. Where optical cable runs */}
                    <div className="rounded-lg bg-[#110C2E] border border-[#292061] p-2.5 space-y-1">
                      <div className="text-[10.5px] font-semibold text-cyan-300 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>কোথায় কোথায় লাইন চলে</span>
                      </div>
                      <div className="text-slate-100 font-medium leading-snug">
                        {trace.whereLineRuns}
                      </div>
                      <div className="text-[11px] text-[#9E97C8] font-mono">
                        ক্যাবল: {trace.cableType}
                      </div>
                    </div>

                    {/* 2. Which TJ feeds the line */}
                    <div className="rounded-lg bg-[#110C2E] border border-[#292061] p-2.5 space-y-1">
                      <div className="text-[10.5px] font-semibold text-violet-300 flex items-center gap-1">
                        <GitBranch className="w-3.5 h-3.5 shrink-0" />
                        <span>কোন টিজি (TJ) থেকে চলে</span>
                      </div>
                      <div className="text-white font-semibold leading-snug">
                        📦 {trace.feederTjName}
                      </div>
                      <div className="text-[11px] text-[#9E97C8]">
                        মোট TJ হপ: {trace.hops.length} টি · স্প্লিটার {onu.splitterRatio}
                      </div>
                    </div>

                    {/* 3. Which Color Core */}
                    <div className="rounded-lg bg-[#110C2E] border border-[#292061] p-2.5 space-y-1.5">
                      <div className="text-[10.5px] font-semibold text-emerald-300 flex items-center gap-1">
                        <Palette className="w-3.5 h-3.5 shrink-0" />
                        <span>কোন কালার কোরে চলে</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ColorCoreBadge coreNumber={trace.tubeNumber} labelPrefix="টিউব" compact />
                        <ColorCoreBadge coreNumber={trace.dropCoreNumber} labelPrefix="ড্রপ" compact />
                      </div>
                    </div>

                    {/* 4. Where is the fault & What happened */}
                    <div className={`rounded-lg border p-2.5 space-y-1 ${faultBannerClass}`}>
                      <div className="text-[11px] font-bold flex items-center gap-1.5">
                        <span>{trace.faultLogo}</span>
                        <span>{trace.faultTagBn}</span>
                      </div>
                      <div className="text-[11px] leading-snug">
                        <strong>কোথায় সমস্যা:</strong> {trace.faultLocationBn}
                      </div>
                      <div className="text-[11px] leading-snug opacity-95">
                        <strong>কি হয়েছে:</strong> {trace.faultReasonBn}
                      </div>
                    </div>
                  </div>

                  {/* Core-to-Core Splice Visual Flow Bar ("কোন কোন কোর থেকে কোন কোরে চলে") */}
                  <div className="rounded-lg bg-[#0F0A29] border border-[#292061] px-3 py-2.5">
                    <div className="text-[10.5px] font-semibold text-[#A59ED2] mb-2">
                      কোর-টু-কোর সংযোগ প্রবাহ (কোন কোর থেকে কোন কোরে চলে):
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#181242] border border-cyan-500/40 text-cyan-200 font-mono text-[11px]">
                        OLT {onu.ponPortId}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#7A72AD] shrink-0" />
                      <ColorCoreBadge coreNumber={trace.oltCoreNumber} labelPrefix="OLT কোর" compact />

                      {trace.hops.map((hop) => (
                        <React.Fragment key={hop.id}>
                          <ArrowRight className="w-3.5 h-3.5 text-[#7A72AD] shrink-0" />
                          <span
                            className={`inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] ${
                              hop.status === 'Cut / LOS'
                                ? 'bg-rose-500/20 border-rose-400/60 text-rose-100'
                                : hop.status === 'High Loss'
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                                : 'bg-[#17113E] border-[#332978] text-slate-100'
                            }`}
                          >
                            <span className="font-semibold text-white">
                              {hop.tjBoxName.split('(')[0].trim()}
                            </span>
                            <span className="text-[#9E97C8] font-mono">({hop.distanceMeters}m):</span>
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full border border-white/50"
                              style={{ backgroundColor: hop.fromColor.hex }}
                            />
                            <span className="font-mono">
                              #{hop.fromCoreNumber} {hop.fromColor.nameBn}
                            </span>
                            <span className="text-cyan-300">→</span>
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-full border border-white/50"
                              style={{ backgroundColor: hop.toColor.hex }}
                            />
                            <span className="font-mono font-semibold text-white">
                              #{hop.toCoreNumber} {hop.toColor.nameBn}
                            </span>
                          </span>
                        </React.Fragment>
                      ))}

                      <ArrowRight className="w-3.5 h-3.5 text-[#7A72AD] shrink-0" />
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 font-medium text-[11px]">
                        গ্রাহক: {trace.customerName} ({trace.customerCode}) · {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded Hop-by-Hop Core & Optical Table + Tools */}
                {isExpanded && (
                  <div className="border-t border-[#292061] bg-[#120D35] p-4 space-y-3">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                            <th className="py-2 pr-3">ধাপ</th>
                            <th className="py-2 pr-3">টিজি (TJ) বক্স ও অবস্থান</th>
                            <th className="py-2 pr-3">ক্যাবল ধরন</th>
                            <th className="py-2 pr-3">ইনকামিং কোর (আসা)</th>
                            <th className="py-2 pr-3">আউটগোয়িং কোর (যাওয়া)</th>
                            <th className="py-2 pr-3">পাওয়ার (In → Out)</th>
                            <th className="py-2 pr-3">স্প্লাইস লস</th>
                            <th className="py-2">অবস্থা ও নোট</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#251E58]">
                          {trace.hops.map((hop) => (
                            <tr key={hop.id} className="hover:bg-white/[0.03]">
                              <td className="py-2.5 pr-3 font-mono text-cyan-300 whitespace-nowrap">
                                #{hop.stepIndex} ({hop.distanceMeters}m)
                              </td>
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-white">{hop.tjBoxName}</div>
                                <div className="text-[11px] text-[#9E97C8]">{hop.segmentLabel}</div>
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-slate-200 whitespace-nowrap">
                                {hop.cableSpec}
                              </td>
                              <td className="py-2.5 pr-3">
                                <ColorCoreBadge coreNumber={hop.fromCoreNumber} compact />
                              </td>
                              <td className="py-2.5 pr-3">
                                <ColorCoreBadge coreNumber={hop.toCoreNumber} compact />
                              </td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                                {hop.inPowerDbm.toFixed(2)} → {hop.outPowerDbm.toFixed(2)} dBm
                              </td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums whitespace-nowrap">
                                <span
                                  className={
                                    hop.spliceLossDb > 1.0
                                      ? 'text-rose-300 font-bold'
                                      : 'text-emerald-300'
                                  }
                                >
                                  -{hop.spliceLossDb.toFixed(2)} dB
                                </span>
                              </td>
                              <td className="py-2.5">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                                    hop.status === 'Cut / LOS'
                                      ? 'bg-rose-500/20 text-rose-200'
                                      : hop.status === 'High Loss'
                                      ? 'bg-amber-500/20 text-amber-200'
                                      : hop.status === 'High Power'
                                      ? 'bg-orange-500/20 text-orange-200'
                                      : 'bg-emerald-500/15 text-emerald-200'
                                  }`}
                                >
                                  {hop.status === 'OK' ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : (
                                    <AlertTriangle className="w-3 h-3" />
                                  )}
                                  <span>{hop.status}</span>
                                </span>
                                <div className="text-[11px] text-[#B5AFDA] mt-0.5">{hop.noteBn}</div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Action Bar inside Expanded Details */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#251E58]">
                      <div className="text-xs text-cyan-200">
                        <strong>করণীয়:</strong> {trace.recommendedActionBn}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {onInspectLine && (
                          <button
                            type="button"
                            onClick={() => onInspectLine(onu)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A134B] hover:bg-[#241B66] border border-[#3B308C] text-xs text-cyan-200 cursor-pointer"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            <span>লাইন ও TJ অ্যানালাইজার</span>
                          </button>
                        )}
                        {onOpenAuditForOnu && (
                          <button
                            type="button"
                            onClick={() => onOpenAuditForOnu(onu.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A134B] hover:bg-[#241B66] border border-[#3B308C] text-xs text-violet-200 cursor-pointer"
                          >
                            <span>ফাইবার অডিট</span>
                          </button>
                        )}
                        <WhatsAppFaultShareButton
                          compact
                          label="WhatsApp Group-এ রুট/সমস্যা পাঠান"
                          reportInput={{
                            customer,
                            onu,
                            optical: trace.opticalAnalysis,
                            problemNotes:
                              trace.faultSeverity !== 'Healthy'
                                ? [`${trace.faultReasonBn} (অবস্থান: ${trace.faultLocationBn})`]
                                : [],
                            downMbps: onu.rxMbps,
                            upMbps: onu.txMbps,
                            pingMs: trace.opticalAnalysis.pingLatencyMs,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Edit Route / TJ / Color Core Modal */}
      {editingTrace && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveEditor}
            className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl bg-[#181242] border border-[#362C7A] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2C2366] shrink-0">
              <div>
                <h3 className="text-sm font-bold text-white">
                  অপটিক্যাল ক্যাবল, টিজি (TJ) ও কোর-টু-কোর রুট সম্পাদনা — {editingTrace.customerName}
                </h3>
                <p className="text-[11px] text-[#9E97C8]">
                  গ্রাহকের বাস্তব ফিল্ডের TJ বক্সের নাম, ক্যাবল টাইপ ও কোন কালার কোর থেকে কোন কালার কোরে স্প্লাইস হয়েছে তা সংরক্ষণ করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTrace(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#B5AFDA] mb-1">কোথায় কোথায় লাইন চলে (রুট করিডোর)</label>
                  <input
                    type="text"
                    value={draftFeederArea}
                    onChange={(e) => setDraftFeederArea(e.target.value)}
                    placeholder="যেমন: OLT রুম → নতুন বাজার → উকিলপাড়া গলি"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#B5AFDA] mb-1">প্রাইমারি ফিডিং টিজি (কোন TJ থেকে চলে)</label>
                  <input
                    type="text"
                    value={draftPrimaryTj}
                    onChange={(e) => setDraftPrimaryTj(e.target.value)}
                    placeholder="যেমন: TJ-3 (বিশ্বরোড মোড় পোল)"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#B5AFDA] mb-1">ক্যাবলের কোর সংখ্যা ও ধরন</label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Route Cable Core Count"
                      value={draftCableCores}
                      onChange={(e) => {
                        const nextCores = Number(e.target.value) as FiberCableCoreCount;
                        setDraftCableCores(nextCores);
                        setDraftCableType(
                          nextCores <= 4
                            ? `${nextCores}F Fiber → 2F Drop`
                            : `${nextCores}F Trunk → ${Math.min(nextCores, 6)}F Dist → 2F Drop`
                        );
                        setDraftHops((list) =>
                          list.map((it) => ({
                            ...it,
                            fromCoreNumber: Math.min(nextCores, Math.max(1, it.fromCoreNumber)),
                            toCoreNumber: Math.min(nextCores, Math.max(1, it.toCoreNumber)),
                          }))
                        );
                      }}
                      className="rounded-lg bg-[#110C2E] border border-cyan-500/45 px-2.5 py-2 text-cyan-200 font-semibold shrink-0"
                    >
                      {FIBER_CABLE_CORE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt} কোর ({opt}F)
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={draftCableType}
                      onChange={(e) => setDraftCableType(e.target.value)}
                      placeholder="যেমন: 4F Fiber → 2F Drop"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[#B5AFDA] mb-1">মেইন ক্যাবল টিউব কালার</label>
                  <select
                    value={draftTubeCore}
                    onChange={(e) => setDraftTubeCore(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  >
                    {TIA_FIBER_COLORS.slice(0, Math.min(12, Math.max(2, draftCableCores))).map((c) => (
                      <option key={c.number} value={c.number}>
                        টিউব #{c.number} — {c.nameBn} ({c.nameEn})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-cyan-300">
                    TJ বক্স ও কোর-টু-কোর স্প্লাইস ধাপসমূহ ({draftHops.length})
                  </div>
                  <button
                    type="button"
                    onClick={handleAddDraftHop}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন TJ হপ যোগ করুন</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {draftHops.map((hop, idx) => (
                    <div
                      key={hop.id}
                      className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                          TJ-{idx + 1} বক্সের নাম
                        </label>
                        <input
                          type="text"
                          value={hop.tjBoxName}
                          onChange={(e) =>
                            setDraftHops((list) =>
                              list.map((it, i) => (i === idx ? { ...it, tjBoxName: e.target.value } : it))
                            )
                          }
                          className="w-full rounded bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10.5px] text-[#9E97C8] mb-1">ক্যাবল স্পেক</label>
                        <input
                          type="text"
                          value={hop.cableSpec}
                          onChange={(e) =>
                            setDraftHops((list) =>
                              list.map((it, i) => (i === idx ? { ...it, cableSpec: e.target.value } : it))
                            )
                          }
                          className="w-full rounded bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10.5px] text-[#9E97C8] mb-1">দূরত্ব (m)</label>
                        <input
                          type="number"
                          min={10}
                          value={hop.distanceMeters ?? 100}
                          onChange={(e) =>
                            setDraftHops((list) =>
                              list.map((it, i) =>
                                i === idx ? { ...it, distanceMeters: Number(e.target.value) || 0 } : it
                              )
                            )
                          }
                          className="w-full rounded bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white font-mono"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-cyan-300 mb-1">কোন কোর থেকে</label>
                        <select
                          value={hop.fromCoreNumber}
                          onChange={(e) =>
                            setDraftHops((list) =>
                              list.map((it, i) =>
                                i === idx ? { ...it, fromCoreNumber: Number(e.target.value) } : it
                              )
                            )
                          }
                          className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 text-white"
                        >
                          {Array.from({ length: draftCableCores }, (_, k) => k + 1).map((coreNum) => {
                            const c = getFiberColor(coreNum);
                            return (
                              <option key={coreNum} value={coreNum}>
                                #{coreNum} {c.nameBn}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-emerald-300 mb-1">কোন কোরে যায়</label>
                        <select
                          value={hop.toCoreNumber}
                          onChange={(e) =>
                            setDraftHops((list) =>
                              list.map((it, i) =>
                                i === idx ? { ...it, toCoreNumber: Number(e.target.value) } : it
                              )
                            )
                          }
                          className="w-full rounded bg-[#181242] border border-[#342B75] px-2 py-1.5 text-white"
                        >
                          {Array.from({ length: draftCableCores }, (_, k) => k + 1).map((coreNum) => {
                            const c = getFiberColor(coreNum);
                            return (
                              <option key={coreNum} value={coreNum}>
                                #{coreNum} {c.nameBn}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        {draftHops.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftHops((list) => list.filter((_, i) => i !== idx))
                            }
                            title="হপ মুছুন"
                            className="p-1.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-[#2C2366] bg-[#130E36] shrink-0">
              <button
                type="button"
                onClick={() => setEditingTrace(null)}
                className="px-4 py-2 rounded-lg text-xs text-[#C4BEE8] hover:bg-white/[0.06] cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                সংরক্ষণ করুন
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
