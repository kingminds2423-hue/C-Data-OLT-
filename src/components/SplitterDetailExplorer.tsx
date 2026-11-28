import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Cable,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  GitBranch,
  MapPin,
  Plus,
  Search,
  UserPlus,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { CustomerProfile, FiberSplitterUnit, OltPort, OnuDevice, OnuStatus } from '../types/olt';
import { buildCustomerOpticalCableTrace } from '../utils/fiberCoreMap';
import { SPLITTER_LOSS_DB } from '../utils/opticalPath';
import { buildPonTgGraphData, TgCustomerLineNode } from '../utils/ponTgGraph';

interface SplitterDetailExplorerProps {
  ponPorts: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  fiberSplitters?: FiberSplitterUnit[];
  focusSplitterKey?: string | null;
  onUpdateOnu?: (onuId: string, patch: Partial<OnuDevice>) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  onOpenCableRoutes?: () => void;
}

interface SplitterCoreSlot {
  coreNumber: number;
  isUsed: boolean;
  line: TgCustomerLineNode | null;
  customerName: string;
  customerCode: string;
  phone: string;
  destinationArea: string;
  routeSummary: string;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  cableMeters: number;
  status: OnuStatus | 'Free';
  downloadMbps: number;
  uploadMbps: number;
  coreColorNameBn: string;
  coreColorHex: string;
  isCustomAssigned: boolean;
}

interface SplitterUnit {
  id: string;
  ponPortId: string;
  ponLabel: string;
  slotPort: string;
  splitterName: string;
  tgBoxName: string;
  locationArea: string;
  ratio: string;
  capacity: number;
  lossDb: number;
  inputDbm: number;
  outputDbm: number;
  oltTxDbm: number;
  usedCount: number;
  freeCount: number;
  overflowLines: TgCustomerLineNode[];
  onlineCount: number;
  losCount: number;
  massLos: boolean;
  maxCableMeters: number;
  destinationNames: string[];
  cores: SplitterCoreSlot[];
  firstFreeCore: number | null;
  freeCoreNumbers: number[];
}

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] || d);
}

function formatRatioBn(ratio: string): string {
  if (ratio === 'None') return 'ডাইরেক্ট (১:১)';
  return toBnDigits(ratio);
}

function getCoreSignalTone(status: OnuStatus | 'Free', rx: number | null): {
  labelBn: string;
  textClass: string;
  rowClass: string;
  indicatorColor: string;
} {
  if (status === 'Free') {
    return {
      labelBn: 'খালি',
      textClass: 'text-emerald-300',
      rowClass: 'bg-emerald-500/8 border-emerald-500/30 hover:border-emerald-400/60',
      indicatorColor: '#34D399',
    };
  }
  if (status === 'LOS' || status === 'Offline' || (rx !== null && rx < -27)) {
    return {
      labelBn: status === 'LOS' ? 'LOS (কাটা)' : 'অফলাইন',
      textClass: 'text-rose-300',
      rowClass: 'bg-rose-500/12 border-rose-500/45 hover:border-rose-400',
      indicatorColor: '#FB7185',
    };
  }
  if (status === 'Dying Gasp' || (rx !== null && rx < -25) || (rx !== null && rx > -8)) {
    return {
      labelBn: status === 'Dying Gasp' ? 'বিদ্যুৎ নেই' : 'দুর্বল/সতর্কতা',
      textClass: 'text-amber-300',
      rowClass: 'bg-amber-500/12 border-amber-500/45 hover:border-amber-400',
      indicatorColor: '#FBBF24',
    };
  }
  return {
    labelBn: 'ব্যবহৃত · অনলাইন',
    textClass: 'text-cyan-300',
    rowClass: 'bg-[#15103B] border-[#382E7D] hover:border-cyan-400/70',
    indicatorColor: '#22D3EE',
  };
}

export const SplitterDetailExplorer: React.FC<SplitterDetailExplorerProps> = ({
  ponPorts,
  onus,
  customers = [],
  fiberSplitters = [],
  focusSplitterKey = null,
  onUpdateOnu,
  onInspectLine,
  onOpenAuditForOnu,
  onOpenCableRoutes,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [selectedSplitterId, setSelectedSplitterId] = useState<string>('');
  const [selectedCoreNumber, setSelectedCoreNumber] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<'summary' | 'cores'>('summary');

  // Inline modal to assign / edit splitter name, core port, or destination
  const [editingLine, setEditingLine] = useState<{
    onu: OnuDevice;
    customerName: string;
    currentCore: number;
    maxCores: number;
    currentSplitterName: string;
    currentLocation: string;
  } | null>(null);
  const [draftCoreNum, setDraftCoreNum] = useState<number>(1);
  const [draftSplitterName, setDraftSplitterName] = useState<string>('');
  const [draftLocation, setDraftLocation] = useState<string>('');

  const portMap = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ponPorts) map.set(p.id, p);
    return map;
  }, [ponPorts]);

  const splitters: SplitterUnit[] = useMemo(() => {
    const graphPons = buildPonTgGraphData(onus, ponPorts, customers, fiberSplitters);
    const units: SplitterUnit[] = [];

    for (const pon of graphPons) {
      const ponObj = portMap.get(pon.ponPort) || null;
      const oltTxDbm = pon.txPowerDbm ?? 5.0;

      for (const tg of pon.tgs) {
        for (const branch of tg.branches) {
          const capacity = Math.max(1, branch.capacity);
          const coreMap = new Map<number, TgCustomerLineNode>();
          const unplacedQueue: TgCustomerLineNode[] = [];

          // 1. Place lines with explicit user-assigned splitterCoreNumber first
          for (const line of branch.lines) {
            const explicitCore = line.onu.fiberRoute?.splitterCoreNumber;
            if (
              typeof explicitCore === 'number' &&
              explicitCore >= 1 &&
              explicitCore <= capacity &&
              !coreMap.has(explicitCore)
            ) {
              coreMap.set(explicitCore, line);
            } else {
              unplacedQueue.push(line);
            }
          }

          // 2. Assign remaining lines cleanly to sequential free slots; preserve overflow beyond capacity
          let nextSlot = 1;
          const overflowLines: TgCustomerLineNode[] = [];
          for (const line of unplacedQueue) {
            while (nextSlot <= capacity && coreMap.has(nextSlot)) {
              nextSlot += 1;
            }
            if (nextSlot <= capacity) {
              coreMap.set(nextSlot, line);
              nextSlot += 1;
            } else {
              overflowLines.push(line);
            }
          }

          const cores: SplitterCoreSlot[] = [];
          const freeCoreNumbers: number[] = [];
          const destinationSet = new Set<string>();
          let customSplitterLabel = branch.splitterName?.trim() || '';

          for (let coreNum = 1; coreNum <= capacity; coreNum++) {
            const line = coreMap.get(coreNum) || null;
            if (!line) {
              freeCoreNumbers.push(coreNum);
              cores.push({
                coreNumber: coreNum,
                isUsed: false,
                line: null,
                customerName: 'খালি কোর (নতুন সংযোগের জন্য)',
                customerCode: '-',
                phone: '-',
                destinationArea: tg.areaLabel,
                routeSummary: `${tg.tgBox} → খালি পোর্ট`,
                rxPowerDbm: null,
                txPowerDbm: null,
                cableMeters: 0,
                status: 'Free',
                downloadMbps: 0,
                uploadMbps: 0,
                coreColorNameBn: '',
                coreColorHex: '#34D399',
                isCustomAssigned: false,
              });
              continue;
            }

            if (!customSplitterLabel && line.onu.fiberRoute?.splitterName?.trim()) {
              customSplitterLabel = line.onu.fiberRoute.splitterName.trim();
            }

            const trace = buildCustomerOpticalCableTrace(line.onu, ponObj, line.customer);
            const destination =
              line.customer?.address?.trim() ||
              line.customer?.areaZone?.trim() ||
              line.onu.location?.trim() ||
              tg.areaLabel;

            if (destination) {
              destinationSet.add(destination.split(',')[0].trim());
            }

            cores.push({
              coreNumber: coreNum,
              isUsed: true,
              line,
              customerName: line.name,
              customerCode: line.memberId,
              phone: line.mobile,
              destinationArea: destination,
              routeSummary: trace.whereLineRuns || `${pon.ponLabel} → ${tg.tgBox} → ${destination}`,
              rxPowerDbm: line.rxPowerDbm,
              txPowerDbm: line.txPowerDbm,
              cableMeters: line.meter,
              status: line.status,
              downloadMbps: line.downloadMbps,
              uploadMbps: line.uploadMbps,
              coreColorNameBn: trace.dropCoreColor.nameBn,
              coreColorHex: trace.dropCoreColor.hex,
              isCustomAssigned: Boolean(line.onu.fiberRoute?.splitterCoreNumber),
            });
          }

          for (const ov of overflowLines) {
            const dest =
              ov.customer?.address?.trim() ||
              ov.customer?.areaZone?.trim() ||
              ov.onu.location?.trim() ||
              tg.areaLabel;
            if (dest) destinationSet.add(dest.split(',')[0].trim());
          }

          const usedCount = branch.lines.length;
          const freeCount = freeCoreNumbers.length;
          const splitterName =
            customSplitterLabel ||
            `${tg.areaLabel || tg.tgBox} স্প্লিটার (${branch.ratio})`;

          units.push({
            id: branch.id,
            ponPortId: pon.ponPort,
            ponLabel: pon.ponLabel,
            slotPort: pon.slotPort,
            splitterName,
            tgBoxName: tg.tgBox,
            locationArea: tg.areaLabel || pon.description,
            ratio: branch.ratio,
            capacity,
            lossDb: branch.lossDb ?? SPLITTER_LOSS_DB[branch.ratio] ?? 10.5,
            inputDbm: branch.inputDbm,
            outputDbm: branch.outputDbm,
            oltTxDbm,
            usedCount,
            freeCount,
            overflowLines,
            onlineCount: branch.onlineCount,
            losCount: branch.losCount,
            massLos: usedCount > 0 && branch.onlineCount === 0,
            maxCableMeters: branch.maxMeter,
            destinationNames: Array.from(destinationSet),
            cores,
            firstFreeCore: freeCoreNumbers[0] ?? null,
            freeCoreNumbers,
          });
        }
      }
    }

    return units;
  }, [onus, ponPorts, customers, fiberSplitters, portMap]);

  // Filter splitters by PON port & search query (matching splitter name, TG, customer name, area, or MAC)
  const filteredSplitters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return splitters.filter((sp) => {
      if (ponFilter !== 'All' && sp.ponPortId !== ponFilter) return false;
      if (!q) return true;
      const spText = [
        sp.splitterName,
        sp.tgBoxName,
        sp.locationArea,
        sp.ponLabel,
        sp.ratio,
        ...sp.destinationNames,
        ...sp.cores
          .filter((c) => c.isUsed)
          .map(
            (c) =>
              `${c.customerName} ${c.customerCode} ${c.phone} ${c.destinationArea} ${c.routeSummary} ${c.line?.mac || ''}`
          ),
      ]
        .join(' ')
        .toLowerCase();
      return spText.includes(q);
    });
  }, [splitters, ponFilter, searchQuery]);

  // Honor external focusSplitterKey if jumped from PON/TG Tree
  useEffect(() => {
    if (focusSplitterKey && splitters.some((s) => s.id === focusSplitterKey)) {
      setSelectedSplitterId(focusSplitterKey);
      setSelectedCoreNumber(null);
    }
  }, [focusSplitterKey, splitters]);

  // Ensure an active splitter is always selected from filtered list
  useEffect(() => {
    if (filteredSplitters.length === 0) return;
    if (!filteredSplitters.some((s) => s.id === selectedSplitterId)) {
      setSelectedSplitterId(filteredSplitters[0].id);
      setSelectedCoreNumber(null);
    }
  }, [filteredSplitters, selectedSplitterId]);

  const activeSplitter = useMemo(
    () =>
      filteredSplitters.find((s) => s.id === selectedSplitterId) ||
      filteredSplitters[0] ||
      null,
    [filteredSplitters, selectedSplitterId]
  );

  // Global aggregate KPIs
  const globalStats = useMemo(() => {
    let totalCores = 0;
    let usedCores = 0;
    let freeCores = 0;
    let faultCores = 0;
    for (const sp of filteredSplitters) {
      totalCores += sp.capacity;
      usedCores += sp.usedCount;
      freeCores += sp.freeCount;
      faultCores += sp.losCount;
    }
    return {
      splitterCount: filteredSplitters.length,
      totalCores,
      usedCores,
      freeCores,
      faultCores,
    };
  }, [filteredSplitters]);

  const openCoreEditor = (slot: SplitterCoreSlot, splitter: SplitterUnit) => {
    if (!slot.line) return;
    setEditingLine({
      onu: slot.line.onu,
      customerName: slot.customerName,
      currentCore: slot.coreNumber,
      maxCores: splitter.capacity,
      currentSplitterName: splitter.splitterName,
      currentLocation: slot.destinationArea,
    });
    setDraftCoreNum(slot.coreNumber);
    setDraftSplitterName(slot.line.onu.fiberRoute?.splitterName || splitter.splitterName);
    setDraftLocation(slot.line.onu.location || slot.destinationArea);
  };

  const handleSaveCoreAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLine || !onUpdateOnu) return;
    const clampedCore = Math.max(1, Math.min(editingLine.maxCores, Number(draftCoreNum) || 1));
    onUpdateOnu(editingLine.onu.id, {
      location: draftLocation.trim() || editingLine.onu.location,
      fiberRoute: {
        ...editingLine.onu.fiberRoute,
        splitterName: draftSplitterName.trim() || undefined,
        splitterCoreNumber: clampedCore,
        updatedAt: new Date().toLocaleTimeString(),
      },
    });
    setSelectedCoreNumber(clampedCore);
    setEditingLine(null);
  };

  const usedCoreSlots = useMemo(
    () => (activeSplitter ? activeSplitter.cores.filter((c) => c.isUsed) : []),
    [activeSplitter]
  );

  // Highlight matching query lines inside the active splitter
  const qLower = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-4">
      {/* Top Toolbar: Search by Customer / Area / Splitter + PON Filter + KPI Totals */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              স্প্লিটার পাওয়ার, কোর বরাদ্দ ও লাইন রুট বিস্তারিত (Splitter Core & Power Map)
            </h2>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              কোন স্প্লিটারে কত dBm পাওয়ার আছে, কোন কোরে কোন গ্রাহকের লাইন চলছে এবং কোথায় গেছে — নাম অনুযায়ী পূর্ণাঙ্গ বিবরণ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="গ্রাহকের নাম, এলাকা, স্প্লিটার বা MAC লিখুন..."
                className="w-64 sm:w-72 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
              />
            </div>

            <select
              value={ponFilter}
              onChange={(e) => setPonFilter(e.target.value)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-violet-400"
            >
              <option value="All">All PON Ports</option>
              {ponPorts
                .filter((p) => p.group === 'PON')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.slotPort})
                  </option>
                ))}
            </select>

            {onOpenCableRoutes && (
              <button
                type="button"
                onClick={onOpenCableRoutes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#110C2E] hover:bg-[#231B59] border border-emerald-500/40 text-xs font-semibold text-emerald-200 cursor-pointer"
              >
                <Cable className="w-3.5 h-3.5 text-emerald-400" />
                <span>অফিস অপটিক্যাল ক্যাবল দেখুন</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Row (Clean single-elevation tabular-nums) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 border-t border-[#28205C] text-xs">
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5">
            <div className="text-[11px] text-[#9E97C8]">মোট স্প্লিটার বক্স</div>
            <div className="text-lg font-mono font-semibold text-white tabular-nums mt-0.5">
              {toBnDigits(globalStats.splitterCount)} টি
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5">
            <div className="text-[11px] text-[#9E97C8]">মোট স্প্লিটার কোর</div>
            <div className="text-lg font-mono font-semibold text-cyan-300 tabular-nums mt-0.5">
              {toBnDigits(globalStats.totalCores)} কোর
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5">
            <div className="text-[11px] text-[#9E97C8]">ব্যবহৃত লাইন / সচল</div>
            <div className="text-lg font-mono font-semibold text-white tabular-nums mt-0.5">
              <span>{toBnDigits(globalStats.usedCores)} ব্যবহৃত</span>
              {globalStats.faultCores > 0 && (
                <span className="text-xs text-rose-400 ml-2">
                  ({toBnDigits(globalStats.faultCores)} LOS)
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5">
            <div className="text-[11px] text-[#9E97C8]">নতুন সংযোগের খালি কোর</div>
            <div className="text-lg font-mono font-semibold text-emerald-300 tabular-nums mt-0.5">
              {toBnDigits(globalStats.freeCores)} খালি
            </div>
          </div>
        </div>

        {/* Interactive Splitter Selector Grid */}
        {filteredSplitters.length === 0 ? (
          <div className="rounded-lg bg-[#110C2E] border border-dashed border-[#342B75] p-6 text-center text-xs text-[#9E97C8]">
            খোঁজার শর্ত অনুযায়ী কোনো স্প্লিটার বা গ্রাহক পাওয়া যায়নি। সার্চ ফিল্টার পরিবর্তন করে দেখুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {filteredSplitters.map((sp) => {
              const isSelected = activeSplitter?.id === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => {
                    setSelectedSplitterId(sp.id);
                    setSelectedCoreNumber(null);
                  }}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'bg-[#231B59] border-cyan-400 text-white'
                      : sp.massLos
                      ? 'bg-[#1D102E] border-rose-500/45 text-[#DCD7F7] hover:border-rose-400'
                      : 'bg-[#110C2E] border-[#2C2366] text-[#DCD7F7] hover:border-[#4B3F9E]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {sp.splitterName}
                      </div>
                      <div className="text-[11px] text-[#9E97C8] truncate">
                        {sp.ponLabel} · {sp.tgBoxName}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-cyan-300 shrink-0 tabular-nums">
                      {formatRatioBn(sp.ratio)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#28205C]">
                    <span className="text-[#C4BEE8]">
                      In {sp.inputDbm > 0 ? `+${sp.inputDbm}` : sp.inputDbm} → Out{' '}
                      <strong className={sp.outputDbm < -24 ? 'text-rose-300' : 'text-emerald-300'}>
                        {sp.outputDbm > 0 ? `+${sp.outputDbm}` : sp.outputDbm} dBm
                      </strong>
                    </span>
                    <span className="text-[#9E97C8]">
                      {sp.usedCount}/{sp.capacity} ব্যবহৃত
                    </span>
                  </div>

                  <div className="text-[10.5px] text-[#A8A0D4] truncate">
                    কোথায় চলে: {sp.destinationNames.slice(0, 2).join(', ') || sp.locationArea}
                    {sp.destinationNames.length > 2 ? ` +${sp.destinationNames.length - 2}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main 3-Column Visual Splitter Topology Workspace (Matches Reference Layout) */}
      {activeSplitter && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT COLUMN (4 cols): Office Origin + Visual Splitter Box Card with Core 1..N */}
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            {/* Office OLT Feed Origin Strip */}
            <div className="rounded-lg bg-[#0F183E] border border-cyan-500/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-cyan-300 shrink-0" />
                <span className="font-semibold text-cyan-100 truncate">
                  অফিস থেকে · {activeSplitter.ponLabel} ({activeSplitter.slotPort})
                </span>
              </div>
              <span className="font-mono text-[11px] text-cyan-300 tabular-nums shrink-0">
                Tx +{activeSplitter.oltTxDbm.toFixed(1)} dBm
              </span>
            </div>

            {/* Splitter Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#28205C]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center shrink-0">
                  <GitBranch className="w-5 h-5 text-cyan-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    স্প্লিটার {formatRatioBn(activeSplitter.ratio)}
                  </div>
                  <div className="text-[11px] text-[#B5AFDA] truncate flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span>
                      {activeSplitter.tgBoxName} · {activeSplitter.ponLabel}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right font-mono tabular-nums shrink-0">
                <div
                  className={`text-xs font-semibold ${
                    activeSplitter.massLos ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {activeSplitter.massLos ? 'Mass LOS' : 'অনলাইন'}
                </div>
                <div className="text-[11px] text-[#9E97C8]">
                  {toBnDigits(activeSplitter.capacity)} কোর
                </div>
              </div>
            </div>

            {/* Power Budget Mini Telemetry Bar */}
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5 text-center font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-[#9E97C8]">ইনপুট পাওয়ার</div>
                <div className="text-xs font-semibold text-cyan-300 mt-0.5">
                  {activeSplitter.inputDbm > 0 ? `+${activeSplitter.inputDbm}` : activeSplitter.inputDbm} dBm
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-[#9E97C8]">স্প্লিটার লস</div>
                <div className="text-xs font-semibold text-amber-300 mt-0.5">
                  -{activeSplitter.lossDb.toFixed(1)} dB
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-[#9E97C8]">পোর্ট আউটপুট</div>
                <div
                  className={`text-xs font-semibold mt-0.5 ${
                    activeSplitter.outputDbm < -24 ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {activeSplitter.outputDbm > 0 ? `+${activeSplitter.outputDbm}` : activeSplitter.outputDbm} dBm
                </div>
              </div>
            </div>

            {/* Core Rows (কোর ১ .. কোর N) */}
            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
              {activeSplitter.cores.map((slot) => {
                const tone = getCoreSignalTone(slot.status, slot.rxPowerDbm);
                const isFocused = selectedCoreNumber === slot.coreNumber;
                const matchesSearch =
                  Boolean(qLower) &&
                  slot.isUsed &&
                  (`${slot.customerName} ${slot.destinationArea} ${slot.line?.mac || ''}`
                    .toLowerCase()
                    .includes(qLower));

                return (
                  <button
                    key={slot.coreNumber}
                    type="button"
                    onClick={() =>
                      setSelectedCoreNumber((prev) =>
                        prev === slot.coreNumber ? null : slot.coreNumber
                      )
                    }
                    className={`w-full rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isFocused
                        ? 'ring-1 ring-cyan-400 border-cyan-400 bg-[#211A54]'
                        : matchesSearch
                        ? 'ring-1 ring-amber-400/70 ' + tone.rowClass
                        : tone.rowClass
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: slot.isUsed ? tone.indicatorColor : 'transparent',
                          border: `2px solid ${tone.indicatorColor}`,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <span>কোর {toBnDigits(slot.coreNumber)}</span>
                          {slot.isUsed && (
                            <span className="text-[11px] font-normal text-[#C4BEE8] truncate">
                              · {slot.customerName}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8] truncate font-mono tabular-nums">
                          {slot.isUsed
                            ? `${slot.destinationArea} · ${
                                slot.rxPowerDbm !== null ? `${slot.rxPowerDbm.toFixed(2)} dBm` : 'LOS'
                              }`
                            : `ফ্রি · আউটপুট ~${activeSplitter.outputDbm.toFixed(1)} dBm`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`text-[11px] font-semibold ${tone.textClass}`}>
                        {slot.isUsed ? (slot.status === 'Online' ? 'ব্যবহৃত' : slot.status) : 'খালি'}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#6E65A8]" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* MIDDLE COLUMN (4 cols): Connected Customer Lines + Where They Run + Free Core Box */}
          <div className="lg:col-span-4 space-y-3">
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    সংযুক্ত লাইন ও রুট ({toBnDigits(usedCoreSlots.length)} জন গ্রাহক)
                  </h3>
                  <p className="text-[11px] text-[#9E97C8]">
                    কোন কোরে কার লাইন চলে, কোথায় গেছে ও অপটিক্যাল পাওয়ার
                  </p>
                </div>
                {selectedCoreNumber !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedCoreNumber(null)}
                    className="text-[11px] text-cyan-300 hover:text-white cursor-pointer"
                  >
                    সব দেখুন
                  </button>
                )}
              </div>

              {usedCoreSlots.length === 0 ? (
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-5 text-center text-xs text-[#9E97C8]">
                  এই স্প্লিটারে এখনো কোনো গ্রাহক সংযুক্ত নেই। সবগুলো কোর খালি রয়েছে।
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[455px] overflow-y-auto pr-1">
                  {usedCoreSlots
                    .filter((slot) =>
                      selectedCoreNumber === null ? true : slot.coreNumber === selectedCoreNumber
                    )
                    .map((slot) => {
                      const isOnline = slot.status === 'Online';
                      const isCritical =
                        slot.status === 'LOS' ||
                        slot.status === 'Offline' ||
                        (slot.rxPowerDbm !== null && slot.rxPowerDbm < -27);
                      const isWeak =
                        !isCritical &&
                        (slot.status === 'Dying Gasp' ||
                          (slot.rxPowerDbm !== null && slot.rxPowerDbm < -25));

                      return (
                        <div
                          key={slot.coreNumber}
                          className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                            isCritical
                              ? 'bg-rose-950/25 border-rose-500/45'
                              : isWeak
                              ? 'bg-amber-950/20 border-amber-500/45'
                              : 'bg-[#110C2E] border-[#2E256D]'
                          }`}
                        >
                          {/* Top Row: Status + Rx Power */}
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
                              <span>{isOnline ? 'অনলাইন' : slot.status}</span>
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
                              {slot.rxPowerDbm !== null
                                ? `${slot.rxPowerDbm.toFixed(2)} dBm`
                                : 'LOS'}
                            </span>
                          </div>

                          {/* Customer Name + Code + Core Number */}
                          <div>
                            <div className="text-sm font-semibold text-white flex items-center justify-between gap-2">
                              <span className="truncate">{slot.customerName}</span>
                              <span className="font-mono text-[11px] text-cyan-300 shrink-0 tabular-nums">
                                কোর {toBnDigits(slot.coreNumber)} · ব্যবহৃত
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                              {slot.customerCode} · {slot.line?.mac}
                              {slot.phone !== '-' ? ` · ${slot.phone}` : ''}
                            </div>
                          </div>

                          {/* Where Line Runs (কোথায় চলে) */}
                          <div className="rounded-lg bg-[#0B0822] border border-[#241D52] px-2.5 py-2 text-[11px] space-y-1">
                            <div className="text-[#C4BEE8] flex items-start gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                              <span>
                                <strong className="text-slate-200">কোথায় চলে:</strong>{' '}
                                {slot.destinationArea}
                              </span>
                            </div>
                            <div className="text-[#9E97C8] font-mono tabular-nums flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 truncate">
                                <Cable className="w-3 h-3 text-sky-400 shrink-0" />
                                {slot.cableMeters} m · {slot.coreColorNameBn} কোর
                              </span>
                              <span>
                                {slot.downloadMbps.toFixed(1)}↓ / {slot.uploadMbps.toFixed(1)}↑ Mbps
                              </span>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          {slot.line && (
                            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                              {onUpdateOnu && (
                                <button
                                  type="button"
                                  onClick={() => openCoreEditor(slot, activeSplitter)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3 text-violet-300" />
                                  <span>কোর / এলাকা বদলান</span>
                                </button>
                              )}
                              {onInspectLine && (
                                <button
                                  type="button"
                                  onClick={() => onInspectLine(slot.line!.onu)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-white cursor-pointer"
                                >
                                  <Eye className="w-3 h-3 text-cyan-300" />
                                  <span>Inspect</span>
                                </button>
                              )}
                              {onOpenAuditForOnu && (
                                <button
                                  type="button"
                                  onClick={() => onOpenAuditForOnu(slot.line!.onu.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                                >
                                  <Wrench className="w-3 h-3 text-amber-300" />
                                  <span>Audit</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Overflow Lines Warning (When ONUs > Splitter Ratio Capacity) */}
            {activeSplitter.overflowLines.length > 0 && (
              <div className="rounded-xl bg-amber-950/25 border border-amber-500/45 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-300">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      ক্যাপাসিটির চেয়ে {toBnDigits(activeSplitter.overflowLines.length)}টি অতিরিক্ত লাইন ({activeSplitter.ratio})
                    </span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {toBnDigits(activeSplitter.usedCount)}/{toBnDigits(activeSplitter.capacity)}
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/85">
                  এই লাইনগুলো Splitter Management ট্যাব থেকে নতুন বা বড় স্প্লিটারে (১:১৬ / ১:৩২) ম্যাপ করুন:
                </p>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {activeSplitter.overflowLines.map((ov) => (
                    <div
                      key={ov.onu.id}
                      className="rounded-lg bg-[#110C2E] border border-amber-500/30 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">{ov.name}</div>
                        <div className="text-[10.5px] font-mono text-[#9E97C8] truncate">
                          {ov.memberId} · {ov.mac} · {ov.meter}m
                        </div>
                      </div>
                      {onInspectLine && (
                        <button
                          type="button"
                          onClick={() => onInspectLine(ov.onu)}
                          className="px-2 py-1 rounded bg-[#181242] hover:bg-[#261E63] border border-[#342B75] text-[10.5px] text-cyan-200 cursor-pointer shrink-0"
                        >
                          Inspect
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* New Connection Request / Available Free Core Box (Matches Screenshot Green Callout) */}
            <div className="rounded-xl bg-emerald-950/25 border border-emerald-500/45 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>নতুন সংযোগের জন্য উপলব্ধ কোর</span>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-200 tabular-nums">
                  Out {activeSplitter.outputDbm.toFixed(2)} dBm
                </span>
              </div>

              {activeSplitter.firstFreeCore !== null ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      কোর {toBnDigits(activeSplitter.firstFreeCore)} (ফ্রি) — ব্যবহারের জন্য প্রস্তুত
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100/85 leading-relaxed">
                    মোট খালি কোর ({toBnDigits(activeSplitter.freeCount)} টি):{' '}
                    <span className="font-mono">
                      {activeSplitter.freeCoreNumbers
                        .slice(0, 6)
                        .map((n) => `কোর ${toBnDigits(n)}`)
                        .join(', ')}
                      {activeSplitter.freeCoreNumbers.length > 6
                        ? ` (+${toBnDigits(activeSplitter.freeCoreNumbers.length - 6)} আরও)`
                        : ''}
                    </span>
                  </p>
                </div>
              ) : (
                <div className="text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>এই স্প্লিটারের সবগুলো কোর ব্যবহৃত হয়ে গেছে — নতুন স্প্লিটার যোগ করুন।</span>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN (4 cols): "স্প্লিটার এর বিস্তারিত" (Summary & Core List Tabs) */}
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">স্প্লিটার এর বিস্তারিত</h3>
                <p className="text-xs text-[#9E97C8] mt-0.5">
                  ({activeSplitter.splitterName})
                </p>
              </div>
              <span
                className={`font-mono text-xs font-semibold ${
                  activeSplitter.massLos ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {activeSplitter.massLos ? 'Mass LOS' : 'অনলাইন'}
              </span>
            </div>

            {/* 2-Tab Segmented Switcher: সারাংশ / কোর তালিকা */}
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
                কোর তালিকা ({toBnDigits(activeSplitter.capacity)})
              </button>
            </div>

            {detailTab === 'summary' ? (
              <div className="space-y-4">
                {/* Structured Key-Value Summary Table */}
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#221B50] text-xs">
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">স্প্লিটারের ধরন</span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {formatRatioBn(activeSplitter.ratio)} ({activeSplitter.ratio})
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5 gap-3">
                    <span className="text-[#9E97C8] shrink-0">অবস্থান / পপ</span>
                    <span className="font-medium text-white text-right truncate">
                      {activeSplitter.tgBoxName} · {activeSplitter.ponLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">ইনপুট / পোর্ট আউট পাওয়ার</span>
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      {activeSplitter.inputDbm > 0 ? `+${activeSplitter.inputDbm}` : activeSplitter.inputDbm} →{' '}
                      {activeSplitter.outputDbm > 0 ? `+${activeSplitter.outputDbm}` : activeSplitter.outputDbm} dBm
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">মোট কোর</span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {toBnDigits(activeSplitter.capacity)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-[#9E97C8]">ব্যবহৃত কোর</span>
                    <span className="font-mono font-semibold text-amber-300 tabular-nums">
                      {toBnDigits(activeSplitter.usedCount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5 bg-emerald-500/10">
                    <span className="text-emerald-200 font-medium">খালি কোর</span>
                    <span className="font-mono font-bold text-emerald-300 tabular-nums">
                      {toBnDigits(activeSplitter.freeCount)}
                    </span>
                  </div>
                </div>

                {/* কোরের অবস্থা (Core-by-Core Status List matching screenshot) */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-indigo-200">কোরের অবস্থা</div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#20194A] max-h-72 overflow-y-auto">
                    {activeSplitter.cores.map((slot) => {
                      const tone = getCoreSignalTone(slot.status, slot.rxPowerDbm);
                      return (
                        <button
                          key={slot.coreNumber}
                          type="button"
                          onClick={() => setSelectedCoreNumber(slot.coreNumber)}
                          className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-white/[0.03] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: slot.isUsed ? tone.indicatorColor : 'transparent',
                                border: `2px solid ${tone.indicatorColor}`,
                              }}
                            />
                            <span className="font-medium text-white shrink-0">
                              কোর {toBnDigits(slot.coreNumber)}
                            </span>
                            <span className={`truncate ${slot.isUsed ? 'text-[#C4BEE8]' : 'text-emerald-300/90'}`}>
                              — {slot.isUsed ? `${slot.customerName} (${slot.destinationArea})` : 'খালি'}
                            </span>
                          </div>

                          <span className="font-mono text-[11px] text-[#9E97C8] tabular-nums shrink-0">
                            {slot.isUsed
                              ? slot.rxPowerDbm !== null
                                ? `${slot.rxPowerDbm.toFixed(1)} dBm`
                                : 'LOS'
                              : 'ফ্রি'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              /* Full কোর তালিকা (Core List) Detailed View */
              <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                {activeSplitter.cores.map((slot) => {
                  const tone = getCoreSignalTone(slot.status, slot.rxPowerDbm);
                  return (
                    <div
                      key={slot.coreNumber}
                      className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-white">
                            কোর {toBnDigits(slot.coreNumber)}
                          </span>
                          <span className={`text-[11px] font-medium ${tone.textClass}`}>
                            {tone.labelBn}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                          {slot.isUsed
                            ? slot.rxPowerDbm !== null
                              ? `${slot.rxPowerDbm.toFixed(2)} dBm`
                              : 'LOS'
                            : `Out ${activeSplitter.outputDbm.toFixed(2)} dBm`}
                        </span>
                      </div>

                      {slot.isUsed ? (
                        <>
                          <div className="font-medium text-white truncate">{slot.customerName}</div>
                          <div className="text-[11px] text-[#B5AFDA] truncate">
                            কোথায় চলে: {slot.routeSummary}
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9E97C8] tabular-nums pt-1">
                            <span>
                              {slot.cableMeters} m · {slot.line?.mac}
                            </span>
                            {onUpdateOnu && slot.line && (
                              <button
                                type="button"
                                onClick={() => openCoreEditor(slot, activeSplitter)}
                                className="text-cyan-300 hover:text-white cursor-pointer"
                              >
                                কোর বদলান
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="text-[11px] text-emerald-200/80">
                          খালি পোর্ট — {activeSplitter.tgBoxName} থেকে নতুন গ্রাহকের ড্রপ ফাইবার সংযোগ করা যাবে।
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Operational Summary Footer Card (Matches Screenshot Bottom Outcome Box) */}
            <div className="rounded-lg bg-emerald-950/20 border border-emerald-500/35 p-3 text-xs text-emerald-100 leading-relaxed flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <strong>ফলাফল:</strong> এই স্প্লিটারে{' '}
                <span className="font-mono font-semibold text-white">
                  {toBnDigits(activeSplitter.usedCount)}/{toBnDigits(activeSplitter.capacity)}
                </span>{' '}
                কোর ব্যবহৃত ও{' '}
                <span className="font-mono font-semibold text-emerald-300">
                  {toBnDigits(activeSplitter.freeCount)} টি খালি
                </span>{' '}
                আছে। প্রতিটি কোরের পাওয়ার ও রুট ট্র্যাক থাকায় নতুন লাইন দেওয়া ও ফল্ট খোঁজা দ্রুত হয়।
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assign / Edit Splitter Core & Destination Modal */}
      {editingLine && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveCoreAssignment}
            className="w-full max-w-md rounded-xl bg-[#181242] border border-[#342B75] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <span>স্প্লিটার নাম ও কোর নম্বর সেট করুন</span>
              </div>
              <button
                type="button"
                onClick={() => setEditingLine(null)}
                className="text-[#9E97C8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 text-xs">
              <div className="font-semibold text-white">{editingLine.customerName}</div>
              <div className="font-mono text-[#9E97C8] text-[11px] mt-0.5">
                {editingLine.onu.ponPortId} · {editingLine.onu.mac}
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#B5AFDA] mb-1">স্প্লিটারের নাম (Splitter Name)</label>
                <input
                  type="text"
                  value={draftSplitterName}
                  onChange={(e) => setDraftSplitterName(e.target.value)}
                  placeholder="যেমন: মেইন-পপ স্প্লিটার ১:৮"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-[#B5AFDA] mb-1">
                  স্প্লিটার কোর নম্বর (১ থেকে {toBnDigits(editingLine.maxCores)})
                </label>
                <input
                  type="number"
                  min={1}
                  max={editingLine.maxCores}
                  value={draftCoreNum}
                  onChange={(e) => setDraftCoreNum(parseInt(e.target.value, 10) || 1)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white tabular-nums focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-[#B5AFDA] mb-1">কোথায় চলে / এলাকা (Destination)</label>
                <input
                  type="text"
                  value={draftLocation}
                  onChange={(e) => setDraftLocation(e.target.value)}
                  placeholder="যেমন: কলেজ রোড, উত্তর পাড়া"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLine(null)}
                className="px-3.5 py-2 rounded-lg text-xs text-[#C4BEE8] hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Core Mapping</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
