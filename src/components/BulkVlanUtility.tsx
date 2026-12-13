import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckSquare,
  Copy,
  Layers,
  Play,
  RotateCcw,
  Search,
  Square,
  Terminal,
} from 'lucide-react';
import { OltPort, OnuDevice, VlanEntry } from '../types/olt';

interface BulkVlanUtilityProps {
  ports: OltPort[];
  vlans: VlanEntry[];
  onus: OnuDevice[];
  onCreateVlan: (vlan: VlanEntry) => void;
  onBatchMigrateVlan?: (onuIds: string[], targetVlanId: number) => void;
  onNotify: (msg: string) => void;
}

interface BatchExecutionRecord {
  id: string;
  timestamp: string;
  targetVlanId: number;
  totalSelected: number;
  changedCount: number;
  ponBreakdown: string;
}

function extractPonOrder(id: string): number {
  const m = id.match(/(\d+)$/);
  return m ? Number(m[1]) : 999;
}

export const BulkVlanUtility: React.FC<BulkVlanUtilityProps> = ({
  ports,
  vlans,
  onus,
  onCreateVlan,
  onBatchMigrateVlan,
  onNotify,
}) => {
  const [activePonTab, setActivePonTab] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Online' | 'Offline'>('ALL');
  const [currentVlanFilter, setCurrentVlanFilter] = useState<string>('ALL');
  const [onlyMismatched, setOnlyMismatched] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedOnuIds, setSelectedOnuIds] = useState<Set<string>>(() => new Set());

  const [targetVlanInput, setTargetVlanInput] = useState<string>(() =>
    String(vlans.find((v) => v.id !== 1)?.id ?? vlans[0]?.id ?? 201)
  );
  const [autoRegisterMissingVlan, setAutoRegisterMissingVlan] = useState<boolean>(true);
  const [copiedCli, setCopiedCli] = useState<boolean>(false);
  const [executionLog, setExecutionLog] = useState<BatchExecutionRecord[]>([]);

  const parsedTargetVlan = Number(targetVlanInput);
  const isTargetVlanValid =
    Number.isInteger(parsedTargetVlan) && parsedTargetVlan >= 2 && parsedTargetVlan <= 4094;
  const matchedDefinedVlan = useMemo(
    () => vlans.find((v) => v.id === parsedTargetVlan) || null,
    [vlans, parsedTargetVlan]
  );

  // Build sorted list of PON ports from hardware ports + ONUs
  const ponSummaries = useMemo(() => {
    const ponPorts = ports.filter((p) => p.group === 'PON');
    const portIds = new Set<string>(ponPorts.map((p) => p.id));
    onus.forEach((o) => {
      if (o.ponPortId) portIds.add(o.ponPortId);
    });

    return Array.from(portIds)
      .sort((a, b) => extractPonOrder(a) - extractPonOrder(b) || a.localeCompare(b))
      .map((ponId) => {
        const portMeta = ponPorts.find((p) => p.id === ponId);
        const ponOnus = onus.filter((o) => o.ponPortId === ponId);
        const onlineCount = ponOnus.filter((o) => o.status === 'Online').length;
        const selectedCount = ponOnus.filter((o) => selectedOnuIds.has(o.id)).length;
        const distinctVlans = Array.from(new Set(ponOnus.map((o) => o.vlanId))).sort(
          (a, b) => a - b
        );
        return {
          id: ponId,
          label: portMeta?.alias?.trim() || portMeta?.label || ponId,
          slotPort: portMeta?.slotPort || '',
          totalCount: ponOnus.length,
          onlineCount,
          selectedCount,
          distinctVlans,
          ponOnus,
        };
      });
  }, [ports, onus, selectedOnuIds]);

  const distinctCurrentVlans = useMemo(() => {
    return Array.from(new Set(onus.map((o) => o.vlanId))).sort((a, b) => a - b);
  }, [onus]);

  const visibleOnus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return onus
      .filter((o) => {
        if (activePonTab !== 'ALL' && o.ponPortId !== activePonTab) return false;
        if (statusFilter === 'Online' && o.status !== 'Online') return false;
        if (statusFilter === 'Offline' && o.status === 'Online') return false;
        if (currentVlanFilter !== 'ALL' && o.vlanId !== Number(currentVlanFilter)) return false;
        if (onlyMismatched && isTargetVlanValid && o.vlanId === parsedTargetVlan) return false;
        if (!q) return true;
        return (
          o.name.toLowerCase().includes(q) ||
          o.mac.toLowerCase().includes(q) ||
          o.sn.toLowerCase().includes(q) ||
          o.ponPortId.toLowerCase().includes(q) ||
          String(o.onuIndex).includes(q) ||
          String(o.vlanId).includes(q) ||
          o.location.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          extractPonOrder(a.ponPortId) - extractPonOrder(b.ponPortId) ||
          a.onuIndex - b.onuIndex
      );
  }, [
    onus,
    activePonTab,
    statusFilter,
    currentVlanFilter,
    onlyMismatched,
    isTargetVlanValid,
    parsedTargetVlan,
    searchQuery,
  ]);

  const allVisibleSelected =
    visibleOnus.length > 0 && visibleOnus.every((o) => selectedOnuIds.has(o.id));

  const selectedOnusList = useMemo(
    () => onus.filter((o) => selectedOnuIds.has(o.id)),
    [onus, selectedOnuIds]
  );

  const selectedByPon = useMemo(() => {
    const grouped = new Map<string, OnuDevice[]>();
    selectedOnusList.forEach((o) => {
      const list = grouped.get(o.ponPortId) || [];
      list.push(o);
      grouped.set(o.ponPortId, list);
    });
    return Array.from(grouped.entries())
      .sort((a, b) => extractPonOrder(a[0]) - extractPonOrder(b[0]))
      .map(([ponId, list]) => {
        const sorted = [...list].sort((a, b) => a.onuIndex - b.onuIndex);
        const changingCount = isTargetVlanValid
          ? sorted.filter((o) => o.vlanId !== parsedTargetVlan).length
          : sorted.length;
        return {
          ponId,
          count: sorted.length,
          changingCount,
          onus: sorted,
        };
      });
  }, [selectedOnusList, isTargetVlanValid, parsedTargetVlan]);

  const willChangeCount = useMemo(() => {
    if (!isTargetVlanValid) return 0;
    return selectedOnusList.filter((o) => o.vlanId !== parsedTargetVlan).length;
  }, [selectedOnusList, isTargetVlanValid, parsedTargetVlan]);

  // Generate unified OLT batch CLI preview
  const batchCliPreview = useMemo(() => {
    if (selectedByPon.length === 0 || !isTargetVlanValid) {
      return '# Select ONUs by PON port and specify a valid VLAN ID (2–4094) to generate batch command.';
    }
    const lines: string[] = [
      `# Unified Batch VLAN Assignment -> VLAN ${parsedTargetVlan} (${selectedOnusList.length} ONUs)`,
      `vlan ${parsedTargetVlan}`,
    ];
    selectedByPon.forEach(({ ponId, onus: ponList }) => {
      const portMeta = ponSummaries.find((p) => p.id === ponId);
      const slotPort = portMeta?.slotPort || `0/0/${extractPonOrder(ponId)}`;
      const indexRanges = ponList.map((o) => o.onuIndex).join(',');
      lines.push(`interface epon ${slotPort}`);
      lines.push(`  ont port native-vlan ${indexRanges} eth 1 vlan ${parsedTargetVlan}`);
    });
    lines.push('commit');
    return lines.join('\n');
  }, [selectedByPon, selectedOnusList.length, isTargetVlanValid, parsedTargetVlan, ponSummaries]);

  const toggleOneOnu = (onuId: string) => {
    setSelectedOnuIds((prev) => {
      const next = new Set(prev);
      if (next.has(onuId)) next.delete(onuId);
      else next.add(onuId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedOnuIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleOnus.forEach((o) => next.delete(o.id));
      } else {
        visibleOnus.forEach((o) => next.add(o.id));
      }
      return next;
    });
  };

  const toggleEntirePonSelection = (ponId: string) => {
    const pon = ponSummaries.find((p) => p.id === ponId);
    if (!pon || pon.ponOnus.length === 0) return;
    const allInPonSelected = pon.ponOnus.every((o) => selectedOnuIds.has(o.id));
    setSelectedOnuIds((prev) => {
      const next = new Set(prev);
      if (allInPonSelected) {
        pon.ponOnus.forEach((o) => next.delete(o.id));
      } else {
        pon.ponOnus.forEach((o) => next.add(o.id));
      }
      return next;
    });
  };

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(batchCliPreview);
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      onNotify('Clipboard access blocked; copy directly from the command box.');
    }
  };

  const handleApplyBatchVlan = () => {
    if (!isTargetVlanValid) {
      onNotify('Enter a valid VLAN ID between 2 and 4094.');
      return;
    }
    if (selectedOnusList.length === 0) {
      onNotify('Select at least one ONU before running the batch VLAN command.');
      return;
    }

    if (!matchedDefinedVlan && autoRegisterMissingVlan) {
      const affectedPortIds = selectedByPon.map((p) => p.ponId);
      onCreateVlan({
        id: parsedTargetVlan,
        name: `VLAN-${parsedTargetVlan}`,
        type: 'Service',
        taggedPorts: Array.from(new Set(['GE_SFP_2', ...affectedPortIds])),
        untaggedPorts: [],
        description: `Unified batch service VLAN (${affectedPortIds.join(', ')})`,
      });
    }

    const ids = selectedOnusList.map((o) => o.id);
    if (onBatchMigrateVlan) {
      onBatchMigrateVlan(ids, parsedTargetVlan);
    }

    const ponSummaryText = selectedByPon.map((p) => `${p.ponId}(${p.count})`).join(', ');
    setExecutionLog((prev) => [
      {
        id: `batch-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString([], { hour12: false }),
        targetVlanId: parsedTargetVlan,
        totalSelected: ids.length,
        changedCount: willChangeCount,
        ponBreakdown: ponSummaryText,
      },
      ...prev.slice(0, 5),
    ]);
    setSelectedOnuIds(new Set());
  };

  return (
    <div className="space-y-4">
      {/* PON Port Quick-Select Strip */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-300" />
              <span>Select ONUs by PON Port</span>
            </h3>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              Click a PON card to inspect its ONUs, or use Select PON to batch-select an entire PON port across multiple ports.
            </p>
          </div>
          {selectedOnuIds.size > 0 && (
            <button
              type="button"
              onClick={() => setSelectedOnuIds(new Set())}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#110C2E] border border-[#2C2366] text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Selection ({selectedOnuIds.size})</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* All PONs Card */}
          <button
            type="button"
            onClick={() => setActivePonTab('ALL')}
            className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
              activePonTab === 'ALL'
                ? 'bg-[#241C5C] border-cyan-400/70 text-white'
                : 'bg-[#110C2E] border-[#28205C] text-[#C4BEE8] hover:border-[#41368C]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-bold text-cyan-300">ALL PONs</span>
              <span className="text-[11px] font-mono tabular-nums text-white">
                {selectedOnuIds.size}/{onus.length}
              </span>
            </div>
            <div className="text-[11px] text-[#9E97C8] mt-1 font-mono tabular-nums">
              {onus.filter((o) => o.status === 'Online').length} Online · {distinctCurrentVlans.length} VLANs
            </div>
          </button>

          {ponSummaries.map((pon) => {
            const isTabActive = activePonTab === pon.id;
            const allPonSelected =
              pon.totalCount > 0 && pon.selectedCount === pon.totalCount;
            return (
              <div
                key={pon.id}
                onClick={() => setActivePonTab(pon.id)}
                className={`rounded-lg border p-3 transition-colors cursor-pointer ${
                  isTabActive
                    ? 'bg-[#241C5C] border-cyan-400/70'
                    : 'bg-[#110C2E] border-[#28205C] hover:border-[#41368C]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold text-white">
                    {pon.label}
                    {pon.slotPort ? (
                      <span className="text-[10px] text-[#8E86BD] font-normal ml-1">
                        ({pon.slotPort})
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleEntirePonSelection(pon.id);
                    }}
                    disabled={pon.totalCount === 0}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                      allPonSelected
                        ? 'bg-violet-600 border-violet-400 text-white'
                        : 'bg-[#181242] border-[#382E7A] text-cyan-200 hover:border-cyan-400/60'
                    }`}
                  >
                    {allPonSelected ? 'Deselect PON' : 'Select PON'}
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <span className="text-[#9E97C8]">
                    {pon.onlineCount}/{pon.totalCount} up
                  </span>
                  <span
                    className={
                      pon.selectedCount > 0 ? 'text-amber-300 font-semibold' : 'text-[#7F77B0]'
                    }
                  >
                    {pon.selectedCount} selected
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Split Area: Selectable ONU Table (Left) + Batch Command Panel (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: ONU Selection Table */}
        <div className="lg:col-span-7 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | 'Online' | 'Offline')
                }
                aria-label="Filter ONUs by status"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white focus:outline-none focus:border-cyan-400"
              >
                <option value="ALL">All Statuses</option>
                <option value="Online">Online Only</option>
                <option value="Offline">Offline / LOS</option>
              </select>

              <select
                value={currentVlanFilter}
                onChange={(e) => setCurrentVlanFilter(e.target.value)}
                aria-label="Filter ONUs by current VLAN"
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-white focus:outline-none focus:border-cyan-400"
              >
                <option value="ALL">All Current VLANs</option>
                {distinctCurrentVlans.map((vid) => (
                  <option key={vid} value={String(vid)}>
                    Current V{vid}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#342B75] text-[#C4BEE8] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyMismatched}
                  onChange={(e) => setOnlyMismatched(e.target.checked)}
                  className="accent-amber-400 cursor-pointer"
                />
                <span>Only ≠ V{isTargetVlanValid ? parsedTargetVlan : 'Target'}</span>
              </label>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ONU, MAC, Index..."
                className="w-48 sm:w-56 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Selection Quick Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 text-xs">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              disabled={visibleOnus.length === 0}
              className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-white disabled:opacity-40 cursor-pointer"
            >
              {allVisibleSelected ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>
                {allVisibleSelected
                  ? `Deselect Visible (${visibleOnus.length})`
                  : `Select All Visible (${visibleOnus.length})`}
              </span>
            </button>
            <span className="font-mono text-[#B5AFDA] tabular-nums">
              {selectedOnuIds.size} total selected across {selectedByPon.length} PON
              {selectedByPon.length === 1 ? '' : 's'}
            </span>
          </div>

          {/* ONU Table */}
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-lg border border-[#28205C]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#140E38] z-10">
                <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                  <th className="py-2.5 px-3 w-9 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible ONUs"
                      className="w-4 h-4 accent-cyan-400 cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">ONU / MAC</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">PON / Idx</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">VLAN Transition</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#251E58]">
                {visibleOnus.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#9E97C8]">
                      No ONUs match the active PON port or filter settings.
                    </td>
                  </tr>
                ) : (
                  visibleOnus.map((onu) => {
                    const isSelected = selectedOnuIds.has(onu.id);
                    const willChange = isTargetVlanValid && onu.vlanId !== parsedTargetVlan;
                    return (
                      <tr
                        key={onu.id}
                        onClick={() => toggleOneOnu(onu.id)}
                        className={`transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-500/12 hover:bg-cyan-500/18'
                            : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td
                          className="py-2 px-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleOneOnu(onu.id)}
                            aria-label={`Select ${onu.name}`}
                            className="w-4 h-4 accent-cyan-400 cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-white truncate max-w-[190px]">
                            {onu.name}
                          </div>
                          <div className="font-mono text-[10.5px] text-[#8D85BA] tabular-nums">
                            {onu.mac} · {onu.location || 'Unassigned'}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                          {onu.ponPortId} / #{onu.onuIndex}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap tabular-nums">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#110C2E] border border-[#342B75] text-[#D5D0F2]">
                            V{onu.vlanId}
                          </span>
                          {isSelected && isTargetVlanValid && (
                            <>
                              <ArrowRight className="inline w-3 h-3 mx-1.5 text-amber-300" />
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded border ${
                                  willChange
                                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 font-semibold'
                                    : 'bg-slate-700/30 border-slate-600 text-slate-300'
                                }`}
                              >
                                V{parsedTargetVlan}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              onu.status === 'Online'
                                ? 'text-emerald-400'
                                : onu.status === 'LOS'
                                ? 'text-rose-400'
                                : onu.status === 'Dying Gasp'
                                ? 'text-amber-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {onu.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Unified VLAN Configuration & Single Batch Command Executor */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Unified VLAN Batch Assignment
              </h3>
              <p className="text-xs text-[#9E97C8] mt-0.5">
                Pick an existing VLAN or enter any 802.1Q VLAN ID and apply it to all selected ONUs in one batch command.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#9E97C8] mb-1">Preset Defined VLAN</label>
                  <select
                    value={matchedDefinedVlan ? String(matchedDefinedVlan.id) : ''}
                    onChange={(e) => {
                      if (e.target.value) setTargetVlanInput(e.target.value);
                    }}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="">Custom VLAN ID...</option>
                    {vlans.map((v) => (
                      <option key={v.id} value={String(v.id)}>
                        VLAN {v.id} — {v.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[#9E97C8] mb-1">Unified VLAN ID (2–4094)</label>
                  <input
                    type="number"
                    min={2}
                    max={4094}
                    value={targetVlanInput}
                    onChange={(e) => setTargetVlanInput(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono font-semibold text-cyan-200 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              {!isTargetVlanValid && (
                <div className="flex items-center gap-1.5 text-rose-300">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Enter a valid IEEE 802.1Q VLAN ID between 2 and 4094.</span>
                </div>
              )}

              {isTargetVlanValid && !matchedDefinedVlan && (
                <label className="flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRegisterMissingVlan}
                    onChange={(e) => setAutoRegisterMissingVlan(e.target.checked)}
                    className="accent-amber-400 cursor-pointer"
                  />
                  <span>
                    VLAN {parsedTargetVlan} is unlisted — auto-register it in the VLAN table
                  </span>
                </label>
              )}
            </div>

            {/* Selection Breakdown by PON */}
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9E97C8]">Batch Scope Breakdown</span>
                <span className="font-mono text-white font-semibold tabular-nums">
                  {selectedOnusList.length} selected · {willChangeCount} changing
                </span>
              </div>
              {selectedByPon.length === 0 ? (
                <div className="text-[11px] text-[#7D75AE] py-1">
                  No ONUs selected yet. Select ONUs or entire PON ports on the left.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedByPon.map((p) => (
                    <span
                      key={p.ponId}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#1A1447] border border-[#322873] font-mono text-[11px] text-cyan-200 tabular-nums"
                    >
                      <span className="font-bold">{p.ponId}</span>
                      <span className="text-[#9E97C8]">
                        {p.count} ONU{p.count > 1 ? 's' : ''} ({p.changingCount} Δ)
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Single Batch CLI Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#B5AFDA] font-medium flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Single Batch OLT Command</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyCli}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#110C2E] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                >
                  {copiedCli ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-lg bg-[#09061A] border border-[#28205C] p-3 text-[11px] font-mono text-cyan-200 overflow-x-auto max-h-36 leading-relaxed">
                {batchCliPreview}
              </pre>
            </div>

            {/* Single Execute CTA */}
            <button
              type="button"
              disabled={
                !isTargetVlanValid ||
                selectedOnusList.length === 0 ||
                !onBatchMigrateVlan
              }
              onClick={handleApplyBatchVlan}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                Apply Unified VLAN {isTargetVlanValid ? parsedTargetVlan : '—'} to{' '}
                {selectedOnusList.length} ONU{selectedOnusList.length === 1 ? '' : 's'}
              </span>
            </button>
          </div>

          {/* Recent Batch Execution Log */}
          {executionLog.length > 0 && (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-2.5">
              <div className="text-xs font-semibold text-white">
                Recent Batch VLAN Executions
              </div>
              <div className="space-y-1.5">
                {executionLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="text-emerald-300 font-semibold">
                        Applied VLAN {entry.targetVlanId} · {entry.totalSelected} ONUs ({entry.changedCount} updated)
                      </div>
                      <div className="text-[#9E97C8] truncate">{entry.ponBreakdown}</div>
                    </div>
                    <span className="text-[#7E76B0] shrink-0">{entry.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
