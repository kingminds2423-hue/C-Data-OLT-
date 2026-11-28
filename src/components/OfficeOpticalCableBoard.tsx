import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Cable,
  CheckCircle2,
  Edit3,
  Eye,
  MapPin,
  Search,
  UserPlus,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  CustomerProfile,
  FiberCableCoreCount,
  OltPort,
  OnuDevice,
  OnuStatus,
} from '../types/olt';
import {
  CustomerOpticalCableTrace,
  FIBER_CABLE_CORE_OPTIONS,
  FiberColorSpec,
  fitStandardCableCapacity,
  getConfiguredPonCableCoreCount,
  getFiberColor,
} from '../utils/fiberCoreMap';

interface OfficeOpticalCableBoardProps {
  ponPorts: OltPort[];
  traces: Array<{
    onu: OnuDevice;
    customer: CustomerProfile | null;
    trace: CustomerOpticalCableTrace;
  }>;
  onChangePonCableCores?: (ponPortId: string, cores: FiberCableCoreCount) => void;
  onApplyAllPonCableCores?: (cores: FiberCableCoreCount) => void;
  onEditTrace?: (trace: CustomerOpticalCableTrace) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  onOpenSplitters?: () => void;
}

interface OfficeCableCoreSlot {
  coreNumber: number;
  color: FiberColorSpec;
  isUsed: boolean;
  items: Array<{
    onu: OnuDevice;
    customer: CustomerProfile | null;
    trace: CustomerOpticalCableTrace;
  }>;
  primaryItem: {
    onu: OnuDevice;
    customer: CustomerProfile | null;
    trace: CustomerOpticalCableTrace;
  } | null;
  status: OnuStatus | 'Free';
  rxPowerDbm: number | null;
  distanceMeters: number;
  destinationArea: string;
}

interface OfficeOpticalCableUnit {
  id: string;
  ponPortId: string;
  ponLabel: string;
  slotPort: string;
  cableTitle: string;
  cableSpec: string;
  officePopName: string;
  corridorSummary: string;
  txPowerDbm: number;
  capacity: number;
  usedCount: number;
  freeCount: number;
  onlineCount: number;
  losCount: number;
  maxDistanceMeters: number;
  cores: OfficeCableCoreSlot[];
  firstFreeCore: OfficeCableCoreSlot | null;
  freeCores: OfficeCableCoreSlot[];
}

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] || d);
}

export const OfficeOpticalCableBoard: React.FC<OfficeOpticalCableBoardProps> = ({
  ponPorts,
  traces,
  onChangePonCableCores,
  onApplyAllPonCableCores,
  onEditTrace,
  onInspectLine,
  onOpenAuditForOnu,
  onOpenSplitters,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCableId, setSelectedCableId] = useState<string>('');
  const [selectedCoreNum, setSelectedCoreNum] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<'summary' | 'cores'>('summary');

  const cables: OfficeOpticalCableUnit[] = useMemo(() => {
    const ponList = ponPorts.filter((p) => p.group === 'PON');
    const sourcePorts = ponList.length > 0 ? ponList : ponPorts;

    return sourcePorts.map((port) => {
      const portTraces = traces.filter((t) => t.onu.ponPortId === port.id);
      const configuredCapacity = getConfiguredPonCableCoreCount(port, port.id);
      const maxExplicitCustomCore = portTraces.reduce(
        (acc, t) =>
          t.trace.isCustomRoute
            ? Math.max(acc, t.trace.oltCoreNumber, t.trace.dropCoreNumber)
            : acc,
        0
      );
      const capacity =
        maxExplicitCustomCore > configuredCapacity
          ? fitStandardCableCapacity(maxExplicitCustomCore)
          : configuredCapacity;

      const coreBucket = new Map<
        number,
        Array<{
          onu: OnuDevice;
          customer: CustomerProfile | null;
          trace: CustomerOpticalCableTrace;
        }>
      >();

      for (const item of portTraces) {
        const coreNum = Math.max(1, Math.min(capacity, item.trace.oltCoreNumber || 1));
        const existing = coreBucket.get(coreNum) || [];
        existing.push(item);
        coreBucket.set(coreNum, existing);
      }

      const cores: OfficeCableCoreSlot[] = [];
      const freeCores: OfficeCableCoreSlot[] = [];
      let usedCount = 0;
      let onlineCount = 0;
      let losCount = 0;
      let maxDistanceMeters = 0;
      const areaSet = new Set<string>();

      for (let num = 1; num <= capacity; num++) {
        const color = getFiberColor(num);
        const items = coreBucket.get(num) || [];
        const primaryItem = items[0] || null;
        const isUsed = items.length > 0;

        if (isUsed) {
          usedCount += 1;
          for (const it of items) {
            if (it.onu.status === 'Online') onlineCount += 1;
            if (it.onu.status === 'LOS' || it.onu.status === 'Offline') losCount += 1;
            maxDistanceMeters = Math.max(
              maxDistanceMeters,
              it.trace.opticalAnalysis.cableLengthMeters
            );
            if (it.trace.areaZone) areaSet.add(it.trace.areaZone);
          }
        }

        const anyFault = items.find(
          (it) => it.onu.status === 'LOS' || it.onu.status === 'Offline'
        );
        const anyWarn = items.find(
          (it) =>
            it.onu.status === 'Dying Gasp' ||
            (it.onu.rxPowerDbm !== null && it.onu.rxPowerDbm < -25)
        );
        const slotStatus: OnuStatus | 'Free' = !isUsed
          ? 'Free'
          : anyFault
          ? anyFault.onu.status
          : anyWarn
          ? anyWarn.onu.status
          : 'Online';

        const slot: OfficeCableCoreSlot = {
          coreNumber: num,
          color,
          isUsed,
          items,
          primaryItem,
          status: slotStatus,
          rxPowerDbm: primaryItem?.onu.rxPowerDbm ?? null,
          distanceMeters: primaryItem?.trace.opticalAnalysis.cableLengthMeters ?? 0,
          destinationArea:
            items.map((i) => i.trace.areaZone).filter(Boolean).join(', ') ||
            port.description ||
            'ফ্রি কোর',
        };
        cores.push(slot);
        if (!isUsed) freeCores.push(slot);
      }

      const areaList = Array.from(areaSet);
      const corridorSummary =
        areaList.length > 0
          ? areaList.slice(0, 3).join(' · ')
          : port.description || 'মেইন-পপ ফিডার রুট';

      return {
        id: port.id,
        ponPortId: port.id,
        ponLabel: port.label,
        slotPort: port.slotPort,
        cableTitle: `অফিস ${port.label} — ${toBnDigits(capacity)} কোর ক্যাবল`,
        cableSpec: `${capacity}F Fiber Cable`,
        officePopName: `অফিস OLT রুম (${port.slotPort})`,
        corridorSummary,
        txPowerDbm: port.txPowerDbm ?? 5.2,
        capacity,
        usedCount,
        freeCount: freeCores.length,
        onlineCount,
        losCount,
        maxDistanceMeters,
        cores,
        firstFreeCore: freeCores[0] || null,
        freeCores,
      };
    });
  }, [ponPorts, traces]);

  const filteredCables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cables;
    return cables.filter((c) => {
      const hay = [
        c.cableTitle,
        c.ponLabel,
        c.officePopName,
        c.corridorSummary,
        ...c.cores
          .filter((cr) => cr.isUsed)
          .flatMap((cr) =>
            cr.items.map(
              (it) =>
                `${it.trace.customerName} ${it.trace.areaZone} ${it.trace.feederTjName} ${cr.color.nameBn} ${cr.color.nameEn}`
            )
          ),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [cables, searchQuery]);

  useEffect(() => {
    if (filteredCables.length === 0) return;
    if (!filteredCables.some((c) => c.id === selectedCableId)) {
      setSelectedCableId(filteredCables[0].id);
      setSelectedCoreNum(null);
    }
  }, [filteredCables, selectedCableId]);

  const activeCable =
    filteredCables.find((c) => c.id === selectedCableId) || filteredCables[0] || null;

  const usedCoreSlots = useMemo(
    () => (activeCable ? activeCable.cores.filter((c) => c.isUsed) : []),
    [activeCable]
  );

  const visibleUsedLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return usedCoreSlots
      .filter((slot) => (selectedCoreNum === null ? true : slot.coreNumber === selectedCoreNum))
      .flatMap((slot) =>
        slot.items
          .filter((item) => {
            if (!q) return true;
            const text = `${item.trace.customerName} ${item.trace.areaZone} ${item.trace.feederTjName} ${slot.color.nameBn} ${slot.color.nameEn} ${item.onu.mac}`.toLowerCase();
            return (
              text.includes(q) ||
              activeCable?.ponLabel.toLowerCase().includes(q) ||
              activeCable?.corridorSummary.toLowerCase().includes(q)
            );
          })
          .map((item) => ({ slot, item }))
      );
  }, [usedCoreSlots, selectedCoreNum, searchQuery, activeCable]);

  return (
    <div className="space-y-4">
      {/* Office Optical Cable Selector Bar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Building2 className="w-4 h-4 text-cyan-400" />
              <span>অফিস থেকে বের হওয়া অপটিক্যাল ক্যাবল ও কালার কোর ম্যাপ</span>
            </div>
            <p className="text-[11.5px] text-[#9E97C8] mt-0.5">
              অফিস OLT সার্ভার রুম থেকে কোন পোর্টে কোন অপটিক্যাল ক্যাবল বের হয়েছে, কোন কালার কোরে কে চলছে ও কোন কোর খালি আছে
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="গ্রাহক, এলাকা, কালার বা PON খুঁজুন..."
                className="w-60 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
              />
            </div>

            {onOpenSplitters && (
              <button
                type="button"
                onClick={onOpenSplitters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#110C2E] hover:bg-[#231B59] border border-cyan-500/40 text-xs font-semibold text-cyan-200 cursor-pointer"
              >
                <span>স্প্লিটার তথ্য দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {filteredCables.map((cable) => {
            const isSelected = activeCable?.id === cable.id;
            return (
              <button
                key={cable.id}
                type="button"
                onClick={() => {
                  setSelectedCableId(cable.id);
                  setSelectedCoreNum(null);
                }}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-1.5 ${
                  isSelected
                    ? 'bg-[#231B59] border-cyan-400 text-white'
                    : 'bg-[#110C2E] border-[#2C2366] text-[#DCD7F7] hover:border-[#4B3F9E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">{cable.ponLabel}</span>
                  <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                    {cable.cableSpec}
                  </span>
                </div>
                <div className="text-[11px] text-[#B5AFDA] truncate">{cable.corridorSummary}</div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#28205C]">
                  <span className="text-emerald-300">
                    Tx +{cable.txPowerDbm.toFixed(1)} dBm
                  </span>
                  <span className="text-[#C4BEE8]">
                    {toBnDigits(cable.usedCount)}/{toBnDigits(cable.capacity)} ব্যবহৃত
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Column Screenshot-Style Office Optical Cable Visual Workspace */}
      {activeCable && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT COLUMN (4 cols): Office Origin + Optical Cable 12/24 Core Box */}
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            {/* Office Origin Ribbon */}
            <div className="rounded-lg bg-[#0F183E] border border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-cyan-300 shrink-0" />
                <span className="font-semibold text-cyan-100 truncate">
                  অফিস থেকে · {activeCable.officePopName}
                </span>
              </div>
              <span className="font-mono text-[11px] text-emerald-300 tabular-nums shrink-0">
                +{activeCable.txPowerDbm.toFixed(1)} dBm
              </span>
            </div>

            {/* Cable Header */}
            <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#28205C]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                  <Cable className="w-5 h-5 text-sky-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    অপটিক্যাল ক্যাবল ({toBnDigits(activeCable.capacity)} কোর)
                  </div>
                  <div className="text-[11px] text-[#B5AFDA] truncate flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span>{activeCable.corridorSummary}</span>
                  </div>
                </div>
              </div>

              <div className="text-right font-mono tabular-nums shrink-0 space-y-1">
                <div className="text-xs font-semibold text-emerald-400">অনলাইন</div>
                {onChangePonCableCores ? (
                  <div className="flex items-center justify-end gap-1">
                    <select
                      aria-label="PON Cable Core Count"
                      value={activeCable.capacity}
                      onChange={(e) => {
                        const nextCores = Number(e.target.value) as FiberCableCoreCount;
                        onChangePonCableCores(activeCable.ponPortId, nextCores);
                        setSelectedCoreNum(null);
                      }}
                      className="rounded-md bg-[#110C2E] border border-cyan-500/45 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 cursor-pointer focus:outline-none focus:border-cyan-400"
                    >
                      {FIBER_CABLE_CORE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {toBnDigits(opt)} কোর ({opt}F)
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="text-[11px] text-[#9E97C8]">
                    {toBnDigits(activeCable.capacity)} কোর
                  </div>
                )}
              </div>
            </div>

            {onApplyAllPonCableCores && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#110C2E] border border-[#28205C] px-2.5 py-1.5 text-[11px]">
                <span className="text-[#9E97C8]">
                  সক্রিয়: <strong className="text-cyan-200">{toBnDigits(activeCable.capacity)} কোর</strong> ({activeCable.cableSpec})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onApplyAllPonCableCores(activeCable.capacity as FiberCableCoreCount);
                    setSelectedCoreNum(null);
                  }}
                  className="text-cyan-300 hover:text-white font-medium cursor-pointer"
                >
                  সব PON-এ {toBnDigits(activeCable.capacity)} কোর সেট করুন
                </button>
              </div>
            )}

            {/* Core 1..N List with Real TIA Fiber Color Dot & Used/Free Tag */}
            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
              {activeCable.cores.map((slot) => {
                const isSelected = selectedCoreNum === slot.coreNumber;
                const isFault = slot.status === 'LOS' || slot.status === 'Offline';
                const rowToneClass = !slot.isUsed
                  ? 'bg-emerald-500/8 border-emerald-500/30 hover:border-emerald-400/60'
                  : isFault
                  ? 'bg-rose-500/12 border-rose-500/45 hover:border-rose-400'
                  : 'bg-[#15103B] border-[#382E7D] hover:border-cyan-400/70';

                const customerPreview = slot.items
                  .slice(0, 2)
                  .map((it) => it.trace.customerName)
                  .join(', ');

                return (
                  <button
                    key={slot.coreNumber}
                    type="button"
                    onClick={() =>
                      setSelectedCoreNum((prev) =>
                        prev === slot.coreNumber ? null : slot.coreNumber
                      )
                    }
                    className={`w-full rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isSelected ? 'ring-1 ring-cyan-400 border-cyan-400 bg-[#211A54]' : rowToneClass
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border"
                        style={{
                          backgroundColor: slot.color.hex,
                          borderColor: slot.color.isLight ? '#475569' : '#FFFFFF88',
                        }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <span className="shrink-0">
                            কোর {toBnDigits(slot.coreNumber)} ({slot.color.nameBn})
                          </span>
                          {slot.isUsed && customerPreview && (
                            <span className="text-[11px] font-normal text-[#C4BEE8] truncate">
                              · {customerPreview}
                              {slot.items.length > 2
                                ? ` +${toBnDigits(slot.items.length - 2)}`
                                : ''}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8] truncate font-mono tabular-nums">
                          {slot.isUsed
                            ? `${toBnDigits(slot.items.length)} কাস্টমার · ${slot.destinationArea} · ${
                                slot.rxPowerDbm !== null ? `${slot.rxPowerDbm.toFixed(2)} dBm` : 'LOS'
                              }`
                            : `ফ্রি ফাইবার কোর (${slot.color.nameEn})`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[11px] font-semibold ${
                          !slot.isUsed
                            ? 'text-emerald-300'
                            : isFault
                            ? 'text-rose-300'
                            : 'text-rose-200'
                        }`}
                      >
                        {slot.isUsed ? 'ব্যবহৃত' : 'খালি'}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#6E65A8]" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* MIDDLE COLUMN (4 cols): Connected Lines & Destinations + Free Core Request Box */}
          <div className="lg:col-span-4 space-y-3">
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    সংযুক্ত ফাইবার লাইন ({toBnDigits(visibleUsedLines.length)} টি সংযোগ)
                  </h3>
                  <p className="text-[11px] text-[#9E97C8]">
                    অফিস থেকে কোন কোরে কোন গ্রাহক ও TJ-তে ক্যাবল গেছে
                  </p>
                </div>
                {selectedCoreNum !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedCoreNum(null)}
                    className="text-[11px] text-cyan-300 hover:text-white cursor-pointer"
                  >
                    সব কোর
                  </button>
                )}
              </div>

              {visibleUsedLines.length === 0 ? (
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-5 text-center text-xs text-[#9E97C8]">
                  এই কোরে কোনো সক্রিয় গ্রাহক লাইন বরাদ্দ নেই — কোরটি খালি আছে।
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[455px] overflow-y-auto pr-1">
                  {visibleUsedLines.map(({ slot, item }) => {
                    const { onu, trace } = item;
                    const isOnline = onu.status === 'Online';
                    const isCritical =
                      onu.status === 'LOS' ||
                      onu.status === 'Offline' ||
                      (onu.rxPowerDbm !== null && onu.rxPowerDbm < -27);
                    const isWeak =
                      !isCritical &&
                      (onu.status === 'Dying Gasp' ||
                        (onu.rxPowerDbm !== null && onu.rxPowerDbm < -25));

                    return (
                      <div
                        key={onu.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          isCritical
                            ? 'bg-rose-950/25 border-rose-500/45'
                            : isWeak
                            ? 'bg-amber-950/20 border-amber-500/45'
                            : 'bg-[#110C2E] border-[#2E256D]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              isOnline
                                ? 'text-emerald-400'
                                : isCritical
                                ? 'text-rose-400'
                                : 'text-amber-300'
                            }`}
                          >
                            {isOnline ? (
                              <Activity className="w-3.5 h-3.5" />
                            ) : isCritical ? (
                              <WifiOff className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            <span>{isOnline ? 'অনলাইন' : onu.status}</span>
                          </span>

                          <span
                            className={`font-mono font-bold tabular-nums ${
                              isCritical
                                ? 'text-rose-300'
                                : isWeak
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                          </span>
                        </div>

                        <div>
                          <div className="text-sm font-semibold text-white flex items-center justify-between gap-2">
                            <span className="truncate">{trace.customerName}</span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300 shrink-0 tabular-nums">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: slot.color.hex }}
                              />
                              কোর {toBnDigits(slot.coreNumber)} ({slot.color.nameBn}) · ব্যবহৃত
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                            {trace.customerCode}
                            {trace.phone ? ` · ${trace.phone}` : ''} · {onu.splitterRatio} · {trace.feederTjName}
                          </div>
                        </div>

                        <div className="rounded-lg bg-[#0B0822] border border-[#241D52] px-2.5 py-2 text-[11px] space-y-1.5">
                          <div className="text-[#C4BEE8] flex items-start gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                            <span>
                              <strong className="text-slate-200">রুট:</strong> {trace.whereLineRuns}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-[#181242] border border-cyan-500/35 text-cyan-200">
                              OLT #{toBnDigits(trace.oltCoreNumber)} {trace.oltCoreColor.nameBn}
                            </span>
                            {trace.hops.map((h) => (
                              <React.Fragment key={h.id}>
                                <span className="text-[#7A72AD]">→</span>
                                <span className="px-1.5 py-0.5 rounded bg-[#181242] border border-[#342B75] text-slate-200">
                                  {h.tjBoxName.split('(')[0].trim()} (
                                  {h.fromCoreNumber === h.toCoreNumber
                                    ? `#${toBnDigits(h.fromCoreNumber)} ${h.fromColor.nameBn}`
                                    : `#${toBnDigits(h.fromCoreNumber)} ${h.fromColor.nameBn}→#${toBnDigits(h.toCoreNumber)} ${h.toColor.nameBn}`}
                                  )
                                </span>
                              </React.Fragment>
                            ))}
                            <span className="text-[#7A72AD]">→</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                              {trace.customerName} (#{toBnDigits(trace.dropCoreNumber)} {trace.dropCoreColor.nameBn})
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                          {onEditTrace && (
                            <button
                              type="button"
                              onClick={() => onEditTrace(trace)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3 text-violet-300" />
                              <span>কোর/রুট এডিট</span>
                            </button>
                          )}
                          {onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(onu)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-white cursor-pointer"
                            >
                              <Eye className="w-3 h-3 text-cyan-300" />
                              <span>Inspect</span>
                            </button>
                          )}
                          {onOpenAuditForOnu && (
                            <button
                              type="button"
                              onClick={() => onOpenAuditForOnu(onu.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                            >
                              <Wrench className="w-3 h-3 text-amber-300" />
                              <span>Audit</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* New Connection / Free Cable Core Card */}
            <div className="rounded-xl bg-emerald-950/25 border border-emerald-500/45 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>অফিস থেকে নতুন লাইনের অনুরোধ / ফ্রি কোর</span>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-200 tabular-nums">
                  {toBnDigits(activeCable.freeCount)} ফ্রি
                </span>
              </div>

              {activeCable.firstFreeCore ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      কোর {toBnDigits(activeCable.firstFreeCore.coreNumber)} (
                      {activeCable.firstFreeCore.color.nameBn} — ফ্রি)
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100/85 leading-relaxed">
                    ফ্রি কালার কোর:{' '}
                    <span className="font-mono">
                      {activeCable.freeCores
                        .slice(0, 5)
                        .map((c) => `#${toBnDigits(c.coreNumber)} (${c.color.nameBn})`)
                        .join(', ')}
                      {activeCable.freeCores.length > 5
                        ? ` (+${toBnDigits(activeCable.freeCores.length - 5)} আরও)`
                        : ''}
                    </span>
                  </p>
                </div>
              ) : (
                <div className="text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>এই অফিস ক্যাবলের সবগুলো কোর ব্যবহৃত হয়েছে।</span>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN (4 cols): "অপটিক্যাল ক্যাবল এর বিস্তারিত" (সারাংশ & কোর তালিকা) */}
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">অপটিক্যাল ক্যাবল এর বিস্তারিত</h3>
                <p className="text-xs text-[#9E97C8] mt-0.5">({activeCable.cableTitle})</p>
              </div>
              <span className="font-mono text-xs font-semibold text-emerald-400">অনলাইন</span>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
              <button
                type="button"
                onClick={() => setDetailTab('summary')}
                className={`py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  detailTab === 'summary'
                    ? 'bg-violet-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                সারাংশ
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('cores')}
                className={`py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  detailTab === 'cores'
                    ? 'bg-cyan-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                কোর তালিকা ({toBnDigits(activeCable.capacity)})
              </button>
            </div>

            {detailTab === 'summary' ? (
              <div className="space-y-4">
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#221B50] text-xs">
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">ক্যাবলের ধরন</span>
                    <span className="font-mono font-semibold text-white">
                      {activeCable.cableSpec}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5 gap-3">
                    <span className="text-[#9E97C8] shrink-0">অফিস উৎস</span>
                    <span className="font-medium text-white text-right truncate">
                      {activeCable.officePopName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">মোট কোর</span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {toBnDigits(activeCable.capacity)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">ব্যবহৃত কোর</span>
                    <span className="font-mono font-semibold text-amber-300 tabular-nums">
                      {toBnDigits(activeCable.usedCount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5 bg-emerald-500/10">
                    <span className="text-emerald-200 font-medium">খালি কোর</span>
                    <span className="font-mono font-bold text-emerald-300 tabular-nums">
                      {toBnDigits(activeCable.freeCount)}
                    </span>
                  </div>
                </div>

                {/* কোরের অবস্থা */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-indigo-200">কোরের অবস্থা</div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#20194A] max-h-72 overflow-y-auto">
                    {activeCable.cores.map((slot) => (
                      <button
                        key={slot.coreNumber}
                        type="button"
                        onClick={() => setSelectedCoreNum(slot.coreNumber)}
                        className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-white/[0.03] cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border"
                            style={{
                              backgroundColor: slot.color.hex,
                              borderColor: slot.color.isLight ? '#475569' : '#FFFFFF88',
                            }}
                          />
                          <span className="font-medium text-white shrink-0">
                            কোর {toBnDigits(slot.coreNumber)} ({slot.color.nameBn})
                          </span>
                          <span
                            className={`truncate ${
                              slot.isUsed ? 'text-[#C4BEE8]' : 'text-emerald-300/90'
                            }`}
                          >
                            —{' '}
                            {slot.isUsed
                              ? `${slot.items.map((it) => it.trace.customerName).slice(0, 2).join(', ')}${
                                  slot.items.length > 2 ? ` +${toBnDigits(slot.items.length - 2)}` : ''
                                }`
                              : 'খালি'}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-[11px] shrink-0 ${
                            slot.isUsed ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {slot.isUsed ? `${toBnDigits(slot.items.length)}টি` : 'খালি'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                {activeCable.cores.map((slot) => (
                  <div
                    key={slot.coreNumber}
                    className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-full border"
                          style={{
                            backgroundColor: slot.color.hex,
                            borderColor: slot.color.isLight ? '#475569' : '#FFFFFF88',
                          }}
                        />
                        <span className="font-mono font-semibold text-white">
                          কোর {toBnDigits(slot.coreNumber)} — {slot.color.nameBn} ({slot.color.nameEn})
                        </span>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          slot.isUsed ? 'text-cyan-300' : 'text-emerald-300'
                        }`}
                      >
                        {slot.isUsed ? `${toBnDigits(slot.items.length)} সংযোগ` : 'ফ্রি'}
                      </span>
                    </div>
                    {slot.isUsed ? (
                      <div className="space-y-1 text-[11px] text-[#C4BEE8]">
                        {slot.items.map((i) => (
                          <div
                            key={i.onu.id}
                            className="flex items-center justify-between gap-2 rounded bg-[#181242] px-2 py-1"
                          >
                            <span className="truncate font-medium text-white">
                              {i.trace.customerName}{' '}
                              <span className="text-[#9E97C8] font-mono">({i.trace.customerCode})</span>
                            </span>
                            <span className="font-mono text-[10.5px] text-cyan-300 shrink-0">
                              ড্রপ #{toBnDigits(i.trace.dropCoreNumber)} {i.trace.dropCoreColor.nameBn}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-200/80">
                        খালি অফিস ফাইবার কোর — নতুন স্প্লিটার বা গ্রাহক সংযোগে ব্যবহারযোগ্য।
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Outcome Banner */}
            <div className="rounded-lg bg-emerald-950/20 border border-emerald-500/35 p-3 text-xs text-emerald-100 leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <strong>ফলাফল:</strong> অফিস {activeCable.ponLabel} থেকে বের হওয়া প্রতিটি কালার কোরের ব্যবহার ও খালি কোর স্পষ্ট থাকায় নতুন লাইন ও ফাইবার ফল্ট দ্রুত শনাক্ত করা যায়।
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
