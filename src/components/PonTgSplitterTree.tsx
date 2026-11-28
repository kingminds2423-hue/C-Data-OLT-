import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  GitBranch,
  Layers,
  Search,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CustomerProfile, FiberSplitterUnit, OltPort, OnuDevice, OnuStatus } from '../types/olt';
import {
  PonModuleGraphNode,
  SplitterBranchNode,
  TgBoxNode,
  TgCustomerLineNode,
  buildPonTgGraphData,
} from '../utils/ponTgGraph';

interface PonTgSplitterTreeProps {
  activePon: OltPort;
  ponPorts: OltPort[];
  allOnus: OnuDevice[];
  customers?: CustomerProfile[];
  fiberSplitters?: FiberSplitterUnit[];
  onSelectPon?: (ponId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAudit?: (onuId: string) => void;
  onInspectSplitter?: (splitterId: string) => void;
}

type StatusFilter = 'All' | 'Online' | 'Faults';
type ChartScope = 'tg' | 'pon';

function formatRxSignalMeta(rx: number | null, status: OnuStatus): {
  text: string;
  label: string;
  textClass: string;
} {
  if (rx === null || status === 'LOS' || status === 'Offline') {
    return {
      text: rx !== null ? `${rx.toFixed(2)} dBm` : '-- dBm',
      label: status === 'LOS' ? 'No Signal (LOS)' : status,
      textClass: 'text-rose-400',
    };
  }
  if (rx > -8) {
    return {
      text: `${rx.toFixed(2)} dBm`,
      label: 'High Overload',
      textClass: 'text-amber-300',
    };
  }
  if (rx < -27) {
    return {
      text: `${rx.toFixed(2)} dBm`,
      label: 'Critical Loss',
      textClass: 'text-rose-400',
    };
  }
  if (rx < -25) {
    return {
      text: `${rx.toFixed(2)} dBm`,
      label: 'Weak Signal',
      textClass: 'text-amber-300',
    };
  }
  return {
    text: `${rx.toFixed(2)} dBm`,
    label: 'Optimal',
    textClass: 'text-emerald-400',
  };
}

const ChartTooltipContent: React.FC<{
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; payload?: Record<string, unknown> }>;
  label?: string;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload || {};
  const massLos = Boolean(row.massLosAlert);

  return (
    <div className="rounded-lg bg-[#0D0926] border border-[#342B75] px-3 py-2.5 text-xs shadow-xl">
      <div className="font-semibold text-white mb-1.5 flex items-center justify-between gap-3">
        <span>{label}</span>
        {massLos && (
          <span className="text-rose-400 font-medium">Mass LOS Alert</span>
        )}
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="text-[#B5AFDA] font-sans">{entry.name}:</span>
            <span style={{ color: entry.color || '#E2E8F0' }} className="font-semibold">
              {entry.value}
              {String(entry.name || '').toLowerCase().includes('meter') ? ' m' : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const PonTgSplitterTree: React.FC<PonTgSplitterTreeProps> = ({
  activePon,
  ponPorts,
  allOnus,
  customers = [],
  fiberSplitters = [],
  onSelectPon,
  onInspectLine,
  onOpenAudit,
  onInspectSplitter,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [chartScope, setChartScope] = useState<ChartScope>('tg');
  const [collapsedTgs, setCollapsedTgs] = useState<Record<string, boolean>>({});
  const [collapsedBranches, setCollapsedBranches] = useState<Record<string, boolean>>({});

  // Build full PON -> TG -> Splitter -> Customer hierarchy
  const graphAllPons: PonModuleGraphNode[] = useMemo(
    () => buildPonTgGraphData(allOnus, ponPorts, customers, fiberSplitters),
    [allOnus, ponPorts, customers, fiberSplitters]
  );

  const activePonNode = useMemo(
    () => graphAllPons.find((p) => p.ponPort === activePon.id) || graphAllPons[0],
    [graphAllPons, activePon.id]
  );

  // Filter TGs, branches, and customer lines for active PON
  const filteredTgs: TgBoxNode[] = useMemo(() => {
    if (!activePonNode) return [];
    const q = searchQuery.trim().toLowerCase();

    return activePonNode.tgs
      .map((tg) => {
        const tgMatchesQuery =
          q !== '' &&
          (tg.tgBox.toLowerCase().includes(q) || tg.areaLabel.toLowerCase().includes(q));

        const nextBranches: SplitterBranchNode[] = tg.branches
          .map((br) => {
            const branchMatchesQuery = q !== '' && br.ratio.toLowerCase().includes(q);
            const filteredLines = br.lines.filter((ln) => {
              const statusOk =
                statusFilter === 'All'
                  ? true
                  : statusFilter === 'Online'
                  ? ln.status === 'Online'
                  : ln.status !== 'Online';
              if (!statusOk) return false;
              if (!q || tgMatchesQuery || branchMatchesQuery) return true;
              return (
                ln.name.toLowerCase().includes(q) ||
                ln.memberId.toLowerCase().includes(q) ||
                ln.mobile.toLowerCase().includes(q) ||
                ln.mac.toLowerCase().includes(q) ||
                ln.onu.name.toLowerCase().includes(q)
              );
            });

            return {
              ...br,
              lines: filteredLines,
            };
          })
          .filter((br) => br.lines.length > 0);

        return {
          ...tg,
          branches: nextBranches,
        };
      })
      .filter((tg) => tg.branches.length > 0);
  }, [activePonNode, searchQuery, statusFilter]);

  // Chart data (either Active PON TG boxes or All PON modules)
  const chartData = useMemo(() => {
    if (chartScope === 'pon') {
      return graphAllPons.map((pon) => ({
        name: pon.ponLabel,
        maxMeter: pon.maxCableMeter,
        online: pon.onlineCount,
        los: pon.losCount,
        massLosAlert: pon.totalOnus > 0 && pon.onlineCount === 0,
      }));
    }
    if (!activePonNode) return [];
    return activePonNode.tgs.map((tg) => ({
      name: tg.tgBox.replace(/\s*\([^)]*\)/, ''),
      fullName: tg.tgBox,
      maxMeter: tg.maxMeter,
      online: tg.online,
      los: tg.los,
      massLosAlert: tg.massLosAlert,
    }));
  }, [chartScope, graphAllPons, activePonNode]);

  const toggleTg = (tgId: string) => {
    setCollapsedTgs((prev) => ({ ...prev, [tgId]: !prev[tgId] }));
  };

  const toggleBranch = (brId: string) => {
    setCollapsedBranches((prev) => ({ ...prev, [brId]: !prev[brId] }));
  };

  const handleExpandAll = () => {
    setCollapsedTgs({});
    setCollapsedBranches({});
  };

  const handleCollapseAll = () => {
    if (!activePonNode) return;
    const nextTgs: Record<string, boolean> = {};
    activePonNode.tgs.forEach((tg) => {
      nextTgs[tg.id] = true;
    });
    setCollapsedTgs(nextTgs);
  };

  if (!activePonNode) {
    return (
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-6 text-center text-xs text-[#9E97C8]">
        No PON modules or optical distribution data loaded yet.
      </div>
    );
  }

  const massLosTgs = activePonNode.tgs.filter((tg) => tg.massLosAlert);

  return (
    <div className="space-y-4">
      {/* Visual Graph Chart: PON / TG Cable Length (m) & Online vs LOS */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              PON & TG Visual Graph (Cable Distance & Line Status)
            </h3>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              Max cable meter, online ONUs, and LOS/offline count across{' '}
              {chartScope === 'tg' ? `${activePonNode.ponLabel} TG boxes` : 'all PON modules'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
            <button
              type="button"
              onClick={() => setChartScope('tg')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartScope === 'tg'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              {activePonNode.ponLabel} TG Boxes ({activePonNode.tgs.length})
            </button>
            <button
              type="button"
              onClick={() => setChartScope('pon')}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartScope === 'pon'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              All PON Modules ({graphAllPons.length})
            </button>
          </div>
        </div>

        <div className="h-[220px] w-full">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[#9E97C8] bg-[#110C2E] rounded-lg border border-[#28205C]">
              No TG boxes or ONUs mapped on {activePonNode.ponLabel} yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 6, right: 12, left: -12, bottom: 2 }}
                onClick={(state) => {
                  if (chartScope === 'pon' && state?.activeLabel && onSelectPon) {
                    const matched = graphAllPons.find((p) => p.ponLabel === state.activeLabel);
                    if (matched) onSelectPon(matched.ponPort);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#28205C" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#C4BEE8', fontSize: 11 }}
                  axisLine={{ stroke: '#2C2366' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="count"
                  tick={{ fill: '#9E97C8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="meters"
                  orientation="right"
                  tick={{ fill: '#38BDF8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  unit="m"
                />
                <Tooltip content={<ChartTooltipContent />} />
                <Legend
                  wrapperStyle={{ fontSize: 11, color: '#C4BEE8' }}
                  iconType="square"
                />
                <Bar
                  yAxisId="meters"
                  dataKey="maxMeter"
                  name="Max Cable Length (Meter)"
                  fill="#38BDF8"
                  radius={[4, 4, 0, 0]}
                  barSize={18}
                />
                <Bar
                  yAxisId="count"
                  dataKey="online"
                  name="Online ONU"
                  fill="#10B981"
                  radius={[4, 4, 0, 0]}
                  barSize={18}
                />
                <Bar
                  yAxisId="count"
                  dataKey="los"
                  name="LOS / Offline ONU"
                  fill="#F43F5E"
                  radius={[4, 4, 0, 0]}
                  barSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Hierarchical PON Module / SFP -> TG Box -> Branch / Splitter -> Customer Tree */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
        {/* Toolbar: Title + Search + Status Filter + Expand/Collapse */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              PON Optical Split & TG Box Tree
            </h3>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              PON Module / SFP → TG Box → Splitter Branch (1:8 / 1:4 / 1:16) → গ্রাহক তালিকা
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9E97C8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="গ্রাহক, MAC বা TG খুঁজুন..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#110C2E] border border-[#2B2261] text-xs text-white placeholder:text-[#7D75AE] focus:outline-none focus:border-cyan-400/70 w-48"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
              {(
                [
                  { id: 'All', label: 'All' },
                  { id: 'Online', label: 'Online' },
                  { id: 'Faults', label: 'LOS / Offline' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === item.id
                      ? 'bg-[#2A2166] text-white'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExpandAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#2B2261] text-xs text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={handleCollapseAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#2B2261] text-xs text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Collapse All
            </button>
          </div>
        </div>

        {/* Mass LOS Banner if any TG box has 0 online ONUs */}
        {massLosTgs.length > 0 && (
          <div className="rounded-lg bg-rose-950/40 border border-rose-500/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                <strong>Mass LOS / Main Fiber Alert:</strong>{' '}
                {massLosTgs.map((t) => t.tgBox).join(', ')} বক্সের সব লাইন অফলাইন (ফাইবার ব্যাকবোন বা স্প্লিটার ইনপুট চেক করুন)।
              </span>
            </div>
            <span className="font-mono text-rose-300 tabular-nums">
              {massLosTgs.length} TG Affected
            </span>
          </div>
        )}

        {/* LEVEL 1: Root [PON Module / SFP] Node */}
        <div className="rounded-xl bg-[#120D36] border border-[#342B75] p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4 text-cyan-300" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  PON Module / SFP · {activePonNode.ponLabel} ({activePonNode.slotPort})
                </div>
                <div className="text-xs text-[#9E97C8] mt-0.5">
                  {activePonNode.description} · {activePonNode.tgs.length} TG Boxes ·{' '}
                  {activePonNode.totalOnus} Customers
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[11px] font-sans text-[#9E97C8]">TX Power</div>
                <div className="text-cyan-300 font-semibold">
                  {activePonNode.txPowerDbm !== null
                    ? `${activePonNode.txPowerDbm > 0 ? '+' : ''}${activePonNode.txPowerDbm.toFixed(2)} dBm`
                    : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-[#9E97C8]">Max Meter</div>
                <div className="text-white font-semibold">
                  {activePonNode.maxCableMeter} m
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-[#9E97C8]">Download / Upload</div>
                <div className="text-emerald-300 font-semibold inline-flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-0.5">
                    <ArrowDownToLine className="w-3 h-3" />
                    {activePonNode.downloadMbps} Mbps
                  </span>
                  <span className="text-[#6F67A6]">/</span>
                  <span className="inline-flex items-center gap-0.5 text-sky-300">
                    <ArrowUpFromLine className="w-3 h-3" />
                    {activePonNode.uploadMbps} Mbps
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-[#9E97C8]">ONU Status</div>
                <div className="font-semibold">
                  <span className="text-emerald-400">{activePonNode.onlineCount} Online</span>
                  <span className="text-[#6F67A6] mx-1">·</span>
                  <span className={activePonNode.losCount > 0 ? 'text-rose-400' : 'text-[#9E97C8]'}>
                    {activePonNode.losCount} LOS/Off
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* LEVEL 2: TG Boxes Tree Stem */}
        {filteredTgs.length === 0 ? (
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-6 text-center text-xs text-[#9E97C8]">
            No matching TG boxes or customers on {activePonNode.ponLabel}. Adjust search or status filter.
          </div>
        ) : (
          <div className="relative pl-6 space-y-3">
            {/* Vertical Trunk Connector Line */}
            <div
              aria-hidden="true"
              className="absolute left-2.5 top-0 bottom-5 w-px bg-[#332A73]"
            />

            {filteredTgs.map((tg) => {
              const isTgCollapsed = Boolean(collapsedTgs[tg.id]);
              return (
                <div key={tg.id} className="relative">
                  {/* Horizontal Trunk-to-TG Elbow */}
                  <div
                    aria-hidden="true"
                    className="absolute -left-3.5 top-5 w-3.5 h-px bg-[#332A73]"
                  />

                  {/* TG Box Header Bar */}
                  <div
                    className={`rounded-xl border transition-colors ${
                      tg.massLosAlert
                        ? 'bg-[#1D102C] border-rose-500/45'
                        : 'bg-[#140F3B] border-[#2C2366]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTg(tg.id)}
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.02] rounded-xl transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isTgCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#9E97C8] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-cyan-300 shrink-0" />
                        )}
                        <Layers
                          className={`w-4 h-4 shrink-0 ${
                            tg.massLosAlert ? 'text-rose-400' : 'text-sky-300'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {tg.tgBox}
                          </div>
                          <div className="text-[11px] text-[#9E97C8] font-mono tabular-nums mt-0.5">
                            Input {tg.inputDbm > 0 ? '+' : ''}
                            {tg.inputDbm} dBm · Split {tg.splitRatioSummary} · Feeder{' '}
                            {tg.feederMeter} m · Max {tg.maxMeter} m
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                        {tg.massLosAlert ? (
                          <span className="inline-flex items-center gap-1.5 text-rose-300 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                            Mass LOS Alert ({tg.los} Down)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">{tg.online} Online</span>
                            {tg.los > 0 && (
                              <>
                                <span className="text-[#6F67A6]">·</span>
                                <span className="text-rose-400">{tg.los} LOS/Off</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* LEVEL 3: Branch / Splitter (1:8, 1:4, 1:16...) under TG Box */}
                    {!isTgCollapsed && (
                      <div className="px-4 pb-4 pt-1">
                        <div className="relative pl-6 space-y-3">
                          <div
                            aria-hidden="true"
                            className="absolute left-2.5 top-0 bottom-4 w-px bg-[#2C2366]"
                          />

                          {tg.branches.map((branch) => {
                            const isBranchCollapsed = Boolean(collapsedBranches[branch.id]);
                            return (
                              <div key={branch.id} className="relative">
                                <div
                                  aria-hidden="true"
                                  className="absolute -left-3.5 top-4 w-3.5 h-px bg-[#2C2366]"
                                />

                                {/* Branch / Splitter Header */}
                                <div className="rounded-lg bg-[#0F0B2B] border border-[#261E58] overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() => toggleBranch(branch.id)}
                                    className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2">
                                      {isBranchCollapsed ? (
                                        <ChevronRight className="w-3.5 h-3.5 text-[#9E97C8]" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5 text-violet-300" />
                                      )}
                                      <GitBranch className="w-3.5 h-3.5 text-violet-300" />
                                      <span className="text-xs font-semibold text-white">
                                        Branch / Splitter {branch.ratio}
                                      </span>
                                      <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                                        · Loss {branch.lossDb} dB · Out{' '}
                                        {branch.outputDbm > 0 ? '+' : ''}
                                        {branch.outputDbm} dBm
                                      </span>
                                    </div>

                                    <div className="text-[11px] font-mono tabular-nums text-[#C4BEE8] flex flex-wrap items-center gap-3">
                                      <span>
                                        Ports: {branch.lines.length}/{branch.capacity}
                                      </span>
                                      <span className="text-[#6F67A6]">·</span>
                                      <span>Max {branch.maxMeter} m</span>
                                      <span className="text-[#6F67A6]">·</span>
                                      <span className="text-emerald-300">
                                        {branch.onlineCount} OK
                                      </span>
                                      {branch.losCount > 0 && (
                                        <span className="text-rose-400">
                                          / {branch.losCount} Fault
                                        </span>
                                      )}
                                      {onInspectSplitter && (
                                        <span
                                          role="button"
                                          tabIndex={0}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onInspectSplitter(branch.id);
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              onInspectSplitter(branch.id);
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-400/40 text-cyan-200 font-sans text-[10.5px] font-medium cursor-pointer"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>কোর ও পাওয়ার দেখুন</span>
                                        </span>
                                      )}
                                    </div>
                                  </button>

                                  {/* LEVEL 4: গ্রাহক তালিকা (Customer List) */}
                                  {!isBranchCollapsed && (
                                    <div className="border-t border-[#221B50] overflow-x-auto">
                                      <table className="w-full text-left border-collapse text-xs">
                                        <thead>
                                          <tr className="border-b border-[#221B50] text-[11px] text-[#9E97C8] bg-[#0B0822]">
                                            <th className="py-2 px-3 font-medium">
                                              গ্রাহক তালিকা (Customer / MAC)
                                            </th>
                                            <th className="py-2 px-3 font-medium text-right">
                                              RX Power
                                            </th>
                                            <th className="py-2 px-3 font-medium text-right">
                                              Length (m)
                                            </th>
                                            <th className="py-2 px-3 font-medium">LOS / Status</th>
                                            <th className="py-2 px-3 font-medium text-right">
                                              Action
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#1D1746]">
                                          {branch.lines.map((line: TgCustomerLineNode) => {
                                            const rxMeta = formatRxSignalMeta(
                                              line.rxPowerDbm,
                                              line.status
                                            );
                                            const isHealthy = line.status === 'Online';
                                            return (
                                              <tr
                                                key={line.onu.id}
                                                className="hover:bg-white/[0.025] transition-colors"
                                              >
                                                <td className="py-2.5 px-3">
                                                  <div className="font-medium text-white truncate max-w-[230px]">
                                                    {line.name}
                                                  </div>
                                                  <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                                                    {line.memberId} · {line.mac}
                                                    {line.mobile !== '-' ? ` · ${line.mobile}` : ''}
                                                  </div>
                                                </td>

                                                <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                                  <div className={`font-semibold ${rxMeta.textClass}`}>
                                                    {rxMeta.text}
                                                  </div>
                                                  <div className="text-[10px] font-sans text-[#9E97C8]">
                                                    {rxMeta.label}
                                                  </div>
                                                </td>

                                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-200 whitespace-nowrap">
                                                  <span className="inline-flex items-center gap-1">
                                                    <Cable className="w-3 h-3 text-sky-400" />
                                                    {line.meter} m
                                                  </span>
                                                </td>

                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                  <div className="flex items-center gap-1.5">
                                                    {isHealthy ? (
                                                      <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                                    ) : line.status === 'LOS' ? (
                                                      <WifiOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                                    ) : (
                                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                                                    )}
                                                    <span
                                                      className={`font-medium ${
                                                        isHealthy
                                                          ? 'text-emerald-300'
                                                          : line.status === 'LOS'
                                                          ? 'text-rose-400'
                                                          : 'text-amber-300'
                                                      }`}
                                                    >
                                                      {line.status}
                                                    </span>
                                                  </div>
                                                  {!isHealthy && (
                                                    <div className="text-[10px] text-[#B5AFDA] truncate max-w-[160px]">
                                                      {line.losReason}
                                                    </div>
                                                  )}
                                                </td>

                                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                                  <div className="inline-flex items-center gap-1.5">
                                                    {onInspectLine && (
                                                      <button
                                                        type="button"
                                                        onClick={() => onInspectLine(line.onu)}
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B144A] hover:bg-[#2A206E] border border-[#342B75] text-[11px] text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                                      >
                                                        <Eye className="w-3 h-3 text-cyan-300" />
                                                        <span>Inspect</span>
                                                      </button>
                                                    )}
                                                    {onOpenAudit && (
                                                      <button
                                                        type="button"
                                                        onClick={() => onOpenAudit(line.onu.id)}
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B144A] hover:bg-[#2A206E] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                                      >
                                                        <Wrench className="w-3 h-3 text-amber-300" />
                                                        <span>TJ Audit</span>
                                                      </button>
                                                    )}
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
