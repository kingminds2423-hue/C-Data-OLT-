import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  GitBranch,
  Layers,
  Link2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerProfile,
  FiberSplitterRatio,
  FiberSplitterUnit,
  OltPort,
  OnuDevice,
} from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import { buildPonTgGraphData, SplitterBranchNode } from '../utils/ponTgGraph';
import {
  buildPonSplitterDistribution,
  getSplitterLossDb,
  parseSplitterCapacity,
  SPLITTER_RATIOS,
} from '../utils/splitterUtils';

interface SplitterManagementViewProps {
  ponPorts: OltPort[];
  onus: OnuDevice[];
  customers: CustomerProfile[];
  fiberSplitters: FiberSplitterUnit[];
  onAddSplitter: (splitter: Omit<FiberSplitterUnit, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateSplitter: (
    splitterId: string,
    patch: Partial<Omit<FiberSplitterUnit, 'id' | 'createdAt'>>
  ) => void;
  onDeleteSplitter: (splitterId: string) => void;
  onAutoGenerateSplitters: () => void;
  onAssignOnuToSplitter: (onuId: string, splitter: FiberSplitterUnit, coreSlot?: number) => void;
  onUnassignOnuFromSplitter: (onuId: string) => void;
  onReconcileCustomerLinks?: () => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenSplitterDetail?: (splitterKey: string) => void;
}

const PORT_BAR_COLORS = [
  '#22D3EE',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#38BDF8',
  '#34D399',
  '#A78BFA',
  '#FB923C',
];

export const SplitterManagementView: React.FC<SplitterManagementViewProps> = ({
  ponPorts,
  onus,
  customers,
  fiberSplitters,
  onAddSplitter,
  onUpdateSplitter,
  onDeleteSplitter,
  onAutoGenerateSplitters,
  onAssignOnuToSplitter,
  onUnassignOnuFromSplitter,
  onReconcileCustomerLinks,
  onInspectLine,
  onOpenSplitterDetail,
}) => {
  const [selectedPonFilter, setSelectedPonFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);

  // Add / Edit Splitter Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSplitter, setEditingSplitter] = useState<FiberSplitterUnit | null>(null);
  const [formName, setFormName] = useState('');
  const [formPonPortId, setFormPonPortId] = useState<string>(ponPorts[0]?.id || 'PON1');
  const [formRatio, setFormRatio] = useState<FiberSplitterRatio>('1:8');
  const [formTgBoxName, setFormTgBoxName] = useState('');
  const [formLocationArea, setFormLocationArea] = useState('');
  const [formInputSource, setFormInputSource] = useState('');
  const [formFeederLossDb, setFormFeederLossDb] = useState('1.8');
  const [formNotes, setFormNotes] = useState('');

  // Assign ONU to Core modal
  const [assignModal, setAssignModal] = useState<{
    splitter: FiberSplitterUnit;
    coreSlot: number;
  } | null>(null);
  const [assignSearch, setAssignSearch] = useState('');

  const customerIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  const newlyMatchedUnlinkedCount = useMemo(
    () =>
      customers.filter((c) => !c.linkedOnuId && Boolean(customerIndex.getOnuForCustomer(c)))
        .length,
    [customers, customerIndex]
  );

  const graphData = useMemo(
    () => buildPonTgGraphData(onus, ponPorts, customers, fiberSplitters),
    [onus, ponPorts, customers, fiberSplitters]
  );

  const distributionData = useMemo(
    () => buildPonSplitterDistribution(ponPorts, fiberSplitters, onus),
    [ponPorts, fiberSplitters, onus]
  );

  const splitterById = useMemo(() => {
    const map = new Map<string, FiberSplitterUnit>();
    for (const s of fiberSplitters) map.set(s.id, s);
    return map;
  }, [fiberSplitters]);

  // Map branches back to persisted FiberSplitterUnit where possible
  const allBranches = useMemo(() => {
    const items: Array<{
      branch: SplitterBranchNode;
      ponPortId: string;
      tgBoxName: string;
      locationArea: string;
      usedCount: number;
      persisted: FiberSplitterUnit | null;
      ponPort: OltPort | undefined;
      overflowCount: number;
    }> = [];

    for (const ponNode of graphData) {
      const ponPort = ponPorts.find((p) => p.id === ponNode.ponPort);
      for (const tg of ponNode.tgs) {
        for (const branch of tg.branches) {
          const persisted = branch.splitterId ? splitterById.get(branch.splitterId) || null : null;
          const usedCount = branch.lines.length;
          const overflowCount = Math.max(0, usedCount - branch.capacity);
          items.push({
            branch,
            ponPortId: persisted?.ponPortId || ponNode.ponPort,
            tgBoxName: persisted?.tgBoxName || tg.tgBox,
            locationArea: persisted?.locationArea || tg.areaLabel,
            usedCount,
            persisted,
            ponPort,
            overflowCount,
          });
        }
      }
    }
    return items;
  }, [graphData, ponPorts, splitterById]);

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBranches.filter(({ branch, ponPortId, tgBoxName, locationArea, persisted }) => {
      if (selectedPonFilter !== 'All' && ponPortId !== selectedPonFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        branch.splitterName || '',
        persisted?.name || '',
        ponPortId,
        tgBoxName,
        locationArea,
        branch.ratio,
        ...branch.lines.map(
          (l) => `${l.onu.name} ${l.onu.mac} ${l.customer?.fullName || l.name} ${l.memberId}`
        ),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allBranches, selectedPonFilter, searchQuery]);

  const activeEntry = useMemo(() => {
    if (filteredBranches.length === 0) return null;
    if (selectedBranchId) {
      const found = filteredBranches.find(
        (b) => b.branch.id === selectedBranchId || b.persisted?.id === selectedBranchId
      );
      if (found) return found;
    }
    return filteredBranches[0];
  }, [filteredBranches, selectedBranchId]);

  const summaryTotals = useMemo(() => {
    const totalSplitters = fiberSplitters.length;
    const totalCores = fiberSplitters.reduce(
      (sum, s) => sum + (s.capacity || parseSplitterCapacity(s.ratio)),
      0
    );
    const mappedOnuIds = new Set<string>();
    let overflowUnits = 0;
    for (const { branch, overflowCount } of allBranches) {
      if (overflowCount > 0) overflowUnits += 1;
      for (const line of branch.lines) {
        if (branch.splitterId) {
          mappedOnuIds.add(line.onu.id);
        }
      }
    }
    const assignedCount = onus.filter(
      (o) => Boolean(o.fiberRoute?.splitterId && splitterById.has(o.fiberRoute.splitterId)) || mappedOnuIds.has(o.id)
    ).length;
    const avgUtil = totalCores > 0 ? Math.min(100, Math.round((assignedCount / totalCores) * 100)) : 0;

    return {
      totalSplitters,
      totalCores,
      assignedCount,
      freeCores: Math.max(0, totalCores - assignedCount),
      avgUtil,
      overflowUnits,
      unmappedOnus: Math.max(0, onus.length - assignedCount),
    };
  }, [fiberSplitters, allBranches, onus, splitterById]);

  const openCreateModal = (defaultPonId?: string) => {
    const ponId = defaultPonId && defaultPonId !== 'All' ? defaultPonId : ponPorts[0]?.id || 'PON1';
    const ponDesc = ponPorts.find((p) => p.id === ponId)?.description || ponId;
    const samePonCount = fiberSplitters.filter((s) => s.ponPortId === ponId).length;
    setEditingSplitter(null);
    setFormPonPortId(ponId);
    setFormRatio('1:8');
    setFormName(`${ponId} Splitter #${samePonCount + 1}`);
    setFormTgBoxName(`TG-${ponId}-${samePonCount + 1}`);
    setFormLocationArea(ponDesc.split('(')[0].trim() || 'Bhola Sadar');
    setFormInputSource(`OLT ${ponId}`);
    setFormFeederLossDb('1.8');
    setFormNotes('');
    setModalOpen(true);
  };

  const openEditModal = (sp: FiberSplitterUnit) => {
    setEditingSplitter(sp);
    setFormName(sp.name);
    setFormPonPortId(sp.ponPortId);
    setFormRatio(sp.ratio);
    setFormTgBoxName(sp.tgBoxName);
    setFormLocationArea(sp.locationArea);
    setFormInputSource(sp.inputSource || `OLT ${sp.ponPortId}`);
    setFormFeederLossDb(String(sp.feederLossDb ?? 1.8));
    setFormNotes(sp.notes || '');
    setModalOpen(true);
  };

  const handleSaveSplitterModal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formName.trim() || `${formPonPortId} Splitter (${formRatio})`;
    const capacity = parseSplitterCapacity(formRatio);
    const lossNum = Number(formFeederLossDb);
    const payload = {
      name: trimmedName,
      ponPortId: formPonPortId || 'PON1',
      ratio: formRatio,
      capacity,
      tgBoxName: formTgBoxName.trim() || `TG-${formPonPortId}`,
      locationArea: formLocationArea.trim() || 'General Zone',
      inputSource: formInputSource.trim() || `OLT ${formPonPortId}`,
      feederLossDb: Number.isFinite(lossNum) && lossNum >= 0 ? Number(lossNum.toFixed(2)) : 1.8,
      notes: formNotes.trim() || undefined,
    };
    if (editingSplitter) {
      onUpdateSplitter(editingSplitter.id, payload);
    } else {
      onAddSplitter(payload);
    }
    setModalOpen(false);
  };

  // Candidate ONUs for assigning to a core slot
  const assignCandidates = useMemo(() => {
    if (!assignModal) return [];
    const q = assignSearch.trim().toLowerCase();
    const targetPon = assignModal.splitter.ponPortId;
    return onus
      .filter((o) => {
        if (!q) return true;
        const cust = customerIndex.getCustomerForOnu(o);
        return (
          o.name.toLowerCase().includes(q) ||
          o.mac.toLowerCase().includes(q) ||
          o.ponPortId.toLowerCase().includes(q) ||
          (cust?.fullName.toLowerCase().includes(q) ?? false) ||
          (cust?.customerCode.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        // Prioritize ONUs on the same PON port that aren't mapped to a splitter yet
        const aSame = a.ponPortId === targetPon ? 1 : 0;
        const bSame = b.ponPortId === targetPon ? 1 : 0;
        if (aSame !== bSame) return bSame - aSame;
        const aUnmapped = a.fiberRoute?.splitterId ? 0 : 1;
        const bUnmapped = b.fiberRoute?.splitterId ? 0 : 1;
        if (aUnmapped !== bUnmapped) return bUnmapped - aUnmapped;
        return a.onuIndex - b.onuIndex;
      });
  }, [assignModal, assignSearch, onus, customerIndex]);

  const unmappedOnusOnFilter = useMemo(() => {
    return onus.filter((o) => {
      if (selectedPonFilter !== 'All' && o.ponPortId !== selectedPonFilter) return false;
      return !o.fiberRoute?.splitterId || !splitterById.has(o.fiberRoute.splitterId);
    });
  }, [onus, selectedPonFilter, splitterById]);

  const activePersisted = useMemo(() => {
    if (!activeEntry) return null;
    if (activeEntry.persisted) return activeEntry.persisted;
    return null;
  }, [activeEntry]);

  // Core slot assignments for the active splitter branch
  const coreSlots = useMemo(() => {
    if (!activeEntry) return [];
    const { branch } = activeEntry;
    const capacity = Math.max(1, branch.capacity);
    const slotMap = new Map<number, (typeof branch.lines)[number]>();
    const unslotted: (typeof branch.lines)[number][] = [];

    for (const line of branch.lines) {
      const explicitCore = line.onu.fiberRoute?.splitterCoreNumber;
      if (
        typeof explicitCore === 'number' &&
        explicitCore >= 1 &&
        explicitCore <= capacity &&
        !slotMap.has(explicitCore)
      ) {
        slotMap.set(explicitCore, line);
      } else {
        unslotted.push(line);
      }
    }

    let cursor = 1;
    const overflow: (typeof branch.lines)[number][] = [];
    for (const line of unslotted) {
      while (cursor <= capacity && slotMap.has(cursor)) cursor++;
      if (cursor <= capacity) {
        slotMap.set(cursor, line);
        cursor++;
      } else {
        overflow.push(line);
      }
    }

    const slots = Array.from({ length: capacity }, (_, i) => {
      const coreNo = i + 1;
      const line = slotMap.get(coreNo) || null;
      const customer = line ? customerIndex.getCustomerForOnu(line.onu) : null;
      return { coreNo, line, customer };
    });

    return { slots, overflow };
  }, [activeEntry, customerIndex]);

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-cyan-400" />
              <h2 className="text-base font-semibold text-white">
                Splitter Management &amp; PON Capacity Mapper
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              Map fiber splitters to PON ports, monitor per-unit core capacity, assign ONUs to cores, and keep customer records synchronized 1-to-1.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={onAutoGenerateSplitters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#41368C] text-cyan-200 font-medium cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Auto-Generate from ONUs</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal(selectedPonFilter)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Map New Splitter</span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2.5">
            <div className="text-[#9E97C8]">Mapped Splitters</div>
            <div className="text-lg font-mono font-bold text-white tabular-nums mt-0.5">
              {summaryTotals.totalSplitters}
              <span className="text-[11px] font-normal text-[#9E97C8] ml-1.5">units</span>
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2.5">
            <div className="text-[#9E97C8]">Total Splitter Cores</div>
            <div className="text-lg font-mono font-bold text-cyan-300 tabular-nums mt-0.5">
              {summaryTotals.totalCores}
              <span className="text-[11px] font-normal text-[#9E97C8] ml-1.5">ports</span>
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2.5">
            <div className="text-[#9E97C8]">Assigned / Free Cores</div>
            <div className="text-lg font-mono font-bold text-emerald-300 tabular-nums mt-0.5">
              {summaryTotals.assignedCount}{' '}
              <span className="text-xs font-normal text-[#9E97C8]">
                / {summaryTotals.freeCores} free
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2.5">
            <div className="text-[#9E97C8]">Overall Capacity Used</div>
            <div className="text-lg font-mono font-bold text-violet-300 tabular-nums mt-0.5">
              {summaryTotals.avgUtil}%
            </div>
          </div>
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2.5 col-span-2 lg:col-span-1">
            <div className="text-[#9E97C8]">Customer ↔ ONU Issues</div>
            <div
              className={`text-lg font-mono font-bold tabular-nums mt-0.5 ${
                customerIndex.mismatches.length > 0 ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {customerIndex.mismatches.length}
              <span className="text-[11px] font-normal text-[#9E97C8] ml-1.5">
                {customerIndex.mismatches.length === 0 ? 'Clean 1:1' : 'Mismatches'}
              </span>
            </div>
          </div>
        </div>

        {/* Customer <-> ONU mismatch alert */}
        {(customerIndex.mismatches.length > 0 || newlyMatchedUnlinkedCount > 0) && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-400/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-amber-200">
                  {customerIndex.mismatches.length > 0
                    ? `${customerIndex.mismatches.length} Customer ↔ ONU link mismatch(es) detected`
                    : `${newlyMatchedUnlinkedCount} unlinked customer(s) match ONUs by MAC/Port hint`}
                </span>
                <div className="text-[11px] text-[#C4BEE8]">
                  {customerIndex.mismatches[0]?.reasonBn ||
                    'Sync links so splitter core cards show accurate customer names & codes.'}
                </div>
              </div>
            </div>
            {onReconcileCustomerLinks && (
              <button
                type="button"
                onClick={onReconcileCustomerLinks}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Fix Customer Links</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Recharts Bar Chart: Fiber Distribution Across All Available PON Ports */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Fiber Splitter Distribution by PON Port
            </h3>
            <p className="text-xs text-[#9E97C8]">
              Number of mapped fiber splitters across all {distributionData.length} available PON ports. Click a bar to filter splitters on that port.
            </p>
          </div>
          {selectedPonFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setSelectedPonFilter('All')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#241C5C] border border-[#41368C] text-xs text-cyan-200 cursor-pointer"
            >
              <span>Filter: {selectedPonFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={230}>
            <BarChart
              data={distributionData}
              margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
              onClick={(state) => {
                const clicked = (
                  state as { activePayload?: Array<{ payload?: { ponPortId?: string } }> }
                )?.activePayload?.[0]?.payload?.ponPortId;
                if (clicked) {
                  setSelectedPonFilter((prev) => (prev === clicked ? 'All' : clicked));
                }
              }}
            >
              <CartesianGrid stroke="#2D2468" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="ponPortId"
                stroke="#5D539C"
                tick={{ fill: '#C4BEE8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                stroke="#5D539C"
                tick={{ fill: '#9E97C8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                width={40}
                label={{
                  value: 'Splitters',
                  angle: -90,
                  position: 'insideLeft',
                  fill: '#9E97C8',
                  fontSize: 11,
                }}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as (typeof distributionData)[number];
                  return (
                    <div className="rounded-lg bg-[#110C2E] border border-[#3B317A] px-3 py-2 text-xs font-mono shadow-xl space-y-1 tabular-nums">
                      <div className="text-white font-semibold">
                        {row.ponLabel} ({row.slotPort}) · {row.status}
                      </div>
                      <div className="text-cyan-300">
                        Splitters Mapped: {row.splitterCount}
                      </div>
                      <div className="text-emerald-300">
                        Total Splitter Cores: {row.totalCapacity}
                      </div>
                      <div className="text-amber-300">
                        Assigned ONUs: {row.assignedOnus} ({row.utilizationPct}% utilized)
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="splitterCount"
                name="Number of Splitters"
                radius={[6, 6, 0, 0]}
                maxBarSize={56}
                className="cursor-pointer"
              >
                {distributionData.map((entry, idx) => {
                  const isDimmed =
                    selectedPonFilter !== 'All' && entry.ponPortId !== selectedPonFilter;
                  return (
                    <Cell
                      key={entry.ponPortId}
                      fill={PORT_BAR_COLORS[idx % PORT_BAR_COLORS.length]}
                      fillOpacity={isDimmed ? 0.35 : 0.92}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedPonFilter('All')}
            className={`px-3 py-1.5 rounded-lg font-mono font-medium cursor-pointer border ${
              selectedPonFilter === 'All'
                ? 'bg-[#2A2166] border-cyan-400/60 text-white'
                : 'bg-[#110C2E] border-[#2C2366] text-[#9E97C8] hover:text-white'
            }`}
          >
            All PONs ({allBranches.length})
          </button>
          {distributionData.map((d) => (
            <button
              key={d.ponPortId}
              type="button"
              onClick={() => setSelectedPonFilter(d.ponPortId)}
              className={`px-3 py-1.5 rounded-lg font-mono font-medium cursor-pointer border tabular-nums ${
                selectedPonFilter === d.ponPortId
                  ? 'bg-[#2A2166] border-cyan-400/60 text-white'
                  : 'bg-[#110C2E] border-[#2C2366] text-[#9E97C8] hover:text-white'
              }`}
            >
              {d.ponPortId} ({d.splitterCount})
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search splitter, TG, area, ONU, customer..."
            className="w-64 sm:w-72 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#7870A6]"
          />
        </div>
      </div>

      {/* Main Split Grid: Splitter Units List + Core Capacity Visualizer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Mapped Splitter Units & Capacity Cards */}
        <div className="lg:col-span-5 space-y-2.5">
          {filteredBranches.length === 0 ? (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-6 text-center space-y-3 text-xs text-[#9E97C8]">
              <div>No splitter units match this filter yet.</div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onAutoGenerateSplitters}
                  className="px-3 py-1.5 rounded-lg bg-[#241C5C] border border-[#41368C] text-cyan-200 font-medium cursor-pointer"
                >
                  Auto-Generate Splitters
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal(selectedPonFilter)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                >
                  + Map New Splitter
                </button>
              </div>
            </div>
          ) : (
            filteredBranches.map(
              ({ branch, ponPortId, tgBoxName, locationArea, usedCount, persisted, overflowCount }) => {
              const isSelected = activeEntry?.branch.id === branch.id;
              const pct =
                branch.capacity > 0
                  ? Math.min(100, Math.round((usedCount / branch.capacity) * 100))
                  : 0;
              const barColor =
                overflowCount > 0 || pct >= 100
                  ? 'bg-rose-500'
                  : pct >= 75
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';

              return (
                <div
                  key={branch.id}
                  onClick={() => setSelectedBranchId(branch.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedBranchId(branch.id);
                    }
                  }}
                  className={`rounded-xl border p-3.5 transition-colors cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'bg-[#241C5C] border-cyan-400/70'
                      : 'bg-[#181242] border-[#2C2366] hover:border-[#4B3EA3]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-mono text-[10.5px] font-semibold">
                          {ponPortId}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200 font-mono text-[10.5px] font-semibold">
                          {branch.ratio}
                        </span>
                        {!persisted && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-mono">
                            Inferred
                          </span>
                        )}
                        <span className="text-sm font-semibold text-white truncate">
                          {branch.splitterName || `${tgBoxName} (${branch.ratio})`}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9E97C8] mt-1 flex flex-wrap items-center gap-2">
                        <span>{tgBoxName}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-violet-300" />
                          {locationArea}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {persisted && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(persisted);
                            }}
                            title="Edit / Remap PON Port & Ratio"
                            className="p-1.5 rounded bg-[#110C2E] border border-[#342B75] text-slate-200 hover:border-cyan-400/60 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSplitter(persisted.id);
                            }}
                            title="Delete Splitter Mapping"
                            className="p-1.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Capacity Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-[#C4BEE8]">
                        Capacity: <strong className="text-white">{usedCount}</strong> /{' '}
                        {branch.capacity} cores ({pct}%)
                      </span>
                      <span
                        className={
                          overflowCount > 0
                            ? 'text-rose-300 font-semibold'
                            : usedCount >= branch.capacity
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }
                      >
                        {overflowCount > 0
                          ? `+${overflowCount} overflow`
                          : `${Math.max(0, branch.capacity - usedCount)} free`}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#110C2E] overflow-hidden border border-[#2D2468]">
                      <div
                        className={`h-full transition-all ${barColor}`}
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Optical Budget Mini Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#28205C] text-[10.5px] font-mono text-[#9E97C8] tabular-nums">
                    <span>
                      In: {branch.inputDbm.toFixed(1)} dBm · Loss: -
                      {((persisted?.feederLossDb ?? 1.8) + branch.lossDb).toFixed(1)} dB
                    </span>
                    <span className="text-cyan-300">
                      Out: {branch.outputDbm.toFixed(1)} dBm
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Selected Splitter Capacity Matrix & Core Assignments */}
        <div className="lg:col-span-7 space-y-4">
          {!activeEntry || Array.isArray(coreSlots) ? (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-8 text-center text-xs text-[#9E97C8]">
              Select a splitter unit on the left to inspect its core capacity matrix and assign ONUs.
            </div>
          ) : (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <GitBranch className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-white">
                      {activeEntry.branch.splitterName || `${activeEntry.tgBoxName} (${activeEntry.branch.ratio})`}
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-mono text-[11px]">
                      {activeEntry.ponPortId} · {activeEntry.branch.ratio}
                    </span>
                  </div>
                  <div className="text-xs text-[#9E97C8] mt-0.5">
                    {activeEntry.tgBoxName} · {activeEntry.locationArea} · Optical Loss:{' '}
                    <span className="font-mono text-white">
                      -{getSplitterLossDb(activeEntry.branch.ratio).toFixed(1)} dB
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {activePersisted && (
                    <button
                      type="button"
                      onClick={() => openEditModal(activePersisted)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#41368C] text-white cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Remap PON / Ratio</span>
                    </button>
                  )}
                  {onOpenSplitterDetail && (
                    <button
                      type="button"
                      onClick={() => onOpenSplitterDetail(activeEntry.branch.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-white font-medium cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Tree Diagram</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Overflow Alert */}
              {coreSlots.overflow.length > 0 && (
                <div className="rounded-lg bg-rose-500/10 border border-rose-400/40 p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-rose-200 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    <span>
                      Capacity Exceeded: {coreSlots.overflow.length} ONU(s) exceed{' '}
                      {activeEntry.branch.ratio} ({activeEntry.branch.capacity} cores)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {coreSlots.overflow.map((line) => (
                      <div
                        key={line.onu.id}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#110C2E] border border-rose-500/40 text-[11px] font-mono"
                      >
                        <span className="text-white">
                          {line.customer?.fullName || line.name || line.onu.name}
                        </span>
                        <span className="text-rose-300">{line.onu.mac}</span>
                        {onInspectLine && (
                          <button
                            type="button"
                            onClick={() => onInspectLine(line.onu)}
                            className="text-cyan-300 hover:underline cursor-pointer"
                          >
                            Inspect
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Interactive Core Slot Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {coreSlots.slots.map(({ coreNo, line, customer }) => {
                  const rxWeak =
                    line && line.onu.rxPowerDbm !== null && line.onu.rxPowerDbm < -25;

                  return (
                    <div
                      key={coreNo}
                      className={`rounded-lg border p-3 text-xs transition-colors ${
                        line
                          ? 'bg-[#110C2E] border-[#342B75]'
                          : 'bg-[#110C2E]/60 border-dashed border-[#2C2366]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                          Core #{coreNo}
                        </span>
                        {line ? (
                          <span
                            className={`text-[10.5px] font-mono font-semibold ${
                              line.onu.status === 'Online'
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {line.onu.status}
                            {line.onu.rxPowerDbm !== null
                              ? ` · ${line.onu.rxPowerDbm.toFixed(2)} dBm`
                              : ''}
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-mono text-emerald-300/80">
                            Available Core
                          </span>
                        )}
                      </div>

                      {line ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white truncate">
                              {customer ? customer.fullName : line.onu.name}
                            </span>
                            {customer && (
                              <span className="font-mono text-[10.5px] text-cyan-300 shrink-0">
                                {customer.customerCode}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[#9E97C8] flex flex-wrap items-center justify-between gap-1">
                            <span>
                              {line.onu.ponPortId}/ONU {line.onu.onuIndex} · {line.onu.mac}
                            </span>
                            {rxWeak && (
                              <span className="text-amber-300">Weak Signal</span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#251E58]">
                            <span className="text-[10.5px] text-[#9E97C8] truncate">
                              {customer
                                ? `Tel: ${customer.phone || 'N/A'}`
                                : `ONU: ${line.onu.name}`}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {onInspectLine && (
                                <button
                                  type="button"
                                  onClick={() => onInspectLine(line.onu)}
                                  className="px-2 py-0.5 rounded bg-violet-600/80 hover:bg-violet-500 text-white text-[10.5px] font-medium cursor-pointer"
                                >
                                  Inspect
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onUnassignOnuFromSplitter(line.onu.id)}
                                title="Unassign ONU from this splitter"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[10.5px] cursor-pointer"
                              >
                                <Unlink className="w-2.5 h-2.5" />
                                <span>Unassign</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-[#8A82BA]">
                            No ONU plugged in
                          </span>
                          {activePersisted ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAssignSearch('');
                                setAssignModal({
                                  splitter: activePersisted,
                                  coreSlot: coreNo,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600/85 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>Assign ONU</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={onAutoGenerateSplitters}
                              className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                            >
                              Save splitter first
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Unmapped ONUs quick hint */}
              {unmappedOnusOnFilter.length > 0 && (
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[#C4BEE8]">
                    <Cpu className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span>
                      <strong>{unmappedOnusOnFilter.length}</strong> ONU(s)
                      {selectedPonFilter !== 'All' ? ` on ${selectedPonFilter}` : ''} are not explicitly mapped to a saved splitter ID yet.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onAutoGenerateSplitters}
                    className="text-cyan-300 hover:underline font-medium cursor-pointer"
                  >
                    Auto-Map Now
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Splitter Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveSplitterModal}
            className="w-full max-w-lg rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#2D2468] pb-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Layers className="w-4 h-4 text-cyan-400" />
                <span>
                  {editingSplitter
                    ? `Edit Splitter — ${editingSplitter.name}`
                    : 'Map New Fiber Splitter to PON Port'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[#9E97C8] mb-1">Splitter Name / Label *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Kalibari Bazar Splitter-1"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Mapped PON Port *</label>
                <select
                  value={formPonPortId}
                  onChange={(e) => setFormPonPortId(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                >
                  {ponPorts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.slotPort}) — {p.description}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Splitter Ratio / Capacity *</label>
                <select
                  value={formRatio}
                  onChange={(e) => setFormRatio(e.target.value as FiberSplitterRatio)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                >
                  {SPLITTER_RATIOS.map((r) => (
                    <option key={r} value={r}>
                      {r} ({parseSplitterCapacity(r)} Cores · -{getSplitterLossDb(r)} dB)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">TG / Distribution Box *</label>
                <input
                  type="text"
                  required
                  value={formTgBoxName}
                  onChange={(e) => setFormTgBoxName(e.target.value)}
                  placeholder="e.g. TG-PON1-Kalibari"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Area / Location</label>
                <input
                  type="text"
                  value={formLocationArea}
                  onChange={(e) => setFormLocationArea(e.target.value)}
                  placeholder="Bhola Sadar"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Feeder Input Source</label>
                <input
                  type="text"
                  value={formInputSource}
                  onChange={(e) => setFormInputSource(e.target.value)}
                  placeholder={`OLT ${formPonPortId}`}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Feeder + Splice Loss (dB)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={25}
                  value={formFeederLossDb}
                  onChange={(e) => setFormFeederLossDb(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[#9E97C8] mb-1">Field Notes</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Pole number, fiber color, or splice tray note"
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2D2468]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 rounded-lg text-[#C4BEE8] hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{editingSplitter ? 'Save Splitter' : 'Create & Map Splitter'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign ONU to Core Modal */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[85vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden text-xs">
            <div className="px-5 py-3.5 bg-[#140E38] border-b border-[#2D2468] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span>
                  Assign ONU to {assignModal.splitter.name} · Core #{assignModal.coreSlot}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAssignModal(null)}
                className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#28205C]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="Search ONU name, MAC, PON port, or customer code..."
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {assignCandidates.length === 0 ? (
                <div className="py-8 text-center text-[#9E97C8]">
                  No matching ONUs found in your OLT database.
                </div>
              ) : (
                assignCandidates.slice(0, 60).map((onu) => {
                  const cust = customerIndex.getCustomerForOnu(onu);
                  const currentSplitter = onu.fiberRoute?.splitterId
                    ? splitterById.get(onu.fiberRoute.splitterId)
                    : undefined;
                  return (
                    <div
                      key={onu.id}
                      className="rounded-lg bg-[#110C2E] border border-[#2D2468] px-3 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-mono text-[10.5px]">
                            {onu.ponPortId}/ONU {onu.onuIndex}
                          </span>
                          <span className="font-semibold text-white truncate">
                            {cust ? `${cust.fullName} (${cust.customerCode})` : onu.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#9E97C8] mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{onu.mac}</span>
                          <span>·</span>
                          <span className={onu.status === 'Online' ? 'text-emerald-300' : 'text-rose-300'}>
                            {onu.status}
                          </span>
                          {currentSplitter && (
                            <span className="text-amber-300">
                              · Currently: {currentSplitter.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAssignOnuToSplitter(onu.id, assignModal.splitter, assignModal.coreSlot);
                          setAssignModal(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0 cursor-pointer"
                      >
                        Plug into Core #{assignModal.coreSlot}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
