import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Download,
  Loader2,
  Play,
  Radio,
  Search,
  Square,
  Wifi,
  XCircle,
} from 'lucide-react';
import { OltPort, OnuDevice } from '../types/olt';

interface BatchFiberAuditPanelProps {
  onus: OnuDevice[];
  ponPorts: OltPort[];
  onInspectSingleOnu: (onuId: string) => void;
}

export interface BatchAuditResult {
  onu: OnuDevice;
  classification: 'Healthy' | 'Degraded';
  pingStatus: 'Reply OK' | 'High Jitter' | 'Timeout';
  latencyMs: number | null;
  pingLossPct: number;
  expectedRxDbm: number;
  actualRxDbm: number | null;
  extraLossDb: number | null;
  reason: string;
}

const SPLITTER_LOSS_DB: Record<string, number> = {
  None: 0,
  '1:2': 3.5,
  '1:4': 7.2,
  '1:8': 10.5,
  '1:16': 13.8,
  '1:32': 17.2,
  '1:64': 20.5,
};

function evaluateOnuBatchCheck(onu: OnuDevice, ponPort?: OltPort): BatchAuditResult {
  const oltTx = ponPort?.txPowerDbm ?? 5.0;
  const fiberLoss = onu.distanceKm * 0.25;
  const splitterLoss = SPLITTER_LOSS_DB[onu.splitterRatio || '1:8'] ?? 10.5;
  const spliceLoss = (onu.tjCount || 2) * 0.1;
  const connectorLoss = 0.6;
  const expectedRxDbm = Number(
    (oltTx - fiberLoss - splitterLoss - spliceLoss - connectorLoss).toFixed(2)
  );
  const actualRxDbm = onu.rxPowerDbm;
  const extraLossDb =
    actualRxDbm !== null ? Number(Math.max(0, expectedRxDbm - actualRxDbm).toFixed(2)) : null;

  // Simulated ICMP/OAM Ping & Latency calculation anchored to optical + line health
  const isOffline = onu.status === 'LOS' || onu.status === 'Dying Gasp' || onu.status === 'Offline';
  const weakRx = actualRxDbm !== null && actualRxDbm < -25;
  const highLoss = extraLossDb !== null && extraLossDb > 1.5;
  const hasErrors = onu.crcErrors > 5 || onu.packetLossPct > 0;

  let pingStatus: BatchAuditResult['pingStatus'] = 'Reply OK';
  let latencyMs: number | null = null;
  let pingLossPct = 0;

  if (isOffline) {
    pingStatus = 'Timeout';
    latencyMs = null;
    pingLossPct = 100;
  } else if (weakRx || highLoss || hasErrors) {
    pingStatus = 'High Jitter';
    const baseMs = 18 + onu.distanceKm * 4 + (onu.crcErrors % 25);
    latencyMs = Number((baseMs + Math.random() * 24).toFixed(1));
    pingLossPct = Math.max(onu.packetLossPct, weakRx ? 6 : 2);
  } else {
    pingStatus = 'Reply OK';
    const baseMs = 2.2 + onu.distanceKm * 1.4;
    latencyMs = Number((baseMs + Math.random() * 3.8).toFixed(1));
    pingLossPct = 0;
  }

  const reasons: string[] = [];
  if (onu.status === 'LOS') reasons.push('Fiber Cut / Optical LOS');
  else if (onu.status === 'Dying Gasp') reasons.push('Power Off (Dying Gasp)');
  else if (onu.status === 'Offline') reasons.push('ONU Offline');
  if (weakRx) reasons.push(`Weak Signal (${actualRxDbm?.toFixed(2)} dBm)`);
  if (highLoss && !isOffline) reasons.push(`Extra Fiber Loss (+${extraLossDb?.toFixed(2)} dB)`);
  if (hasErrors && !isOffline) {
    reasons.push(`CRC ${onu.crcErrors} / Loss ${pingLossPct}%`);
  }
  if (onu.status === 'Online' && !onu.trafficActive) {
    reasons.push('LAN Idle / 0 Mbps');
  }

  const classification: BatchAuditResult['classification'] =
    reasons.length === 0 ? 'Healthy' : 'Degraded';

  return {
    onu,
    classification,
    pingStatus,
    latencyMs,
    pingLossPct,
    expectedRxDbm,
    actualRxDbm,
    extraLossDb,
    reason: reasons.length > 0 ? reasons.join(' · ') : 'Optimal Signal, 0% Ping Loss',
  };
}

export const BatchFiberAuditPanel: React.FC<BatchFiberAuditPanelProps> = ({
  onus,
  ponPorts,
  onInspectSingleOnu,
}) => {
  const [search, setSearch] = useState('');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(onus.slice(0, 12).map((o) => o.id))
  );
  const [running, setRunning] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [results, setResults] = useState<BatchAuditResult[] | null>(null);
  const [resultFilter, setResultFilter] = useState<'All' | 'Degraded' | 'Healthy'>('All');

  const ponMap = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ponPorts) map.set(p.id, p);
    return map;
  }, [ponPorts]);

  const filteredOnus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return onus.filter((o) => {
      if (ponFilter !== 'All' && o.ponPortId !== ponFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q)
      );
    });
  }, [onus, search, ponFilter]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const o of filteredOnus) next.add(o.id);
      return next;
    });
  };

  const selectFaultyOrWeak = () => {
    const next = new Set<string>();
    for (const o of onus) {
      if (
        o.hasAlarm ||
        o.status !== 'Online' ||
        o.crcErrors > 5 ||
        (o.rxPowerDbm !== null && o.rxPowerDbm < -25)
      ) {
        next.add(o.id);
      }
    }
    setSelectedIds(next);
  };

  const selectFirst25 = () => {
    setSelectedIds(new Set(filteredOnus.slice(0, 25).map((o) => o.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleRunBatchAudit = async () => {
    const targets = onus.filter((o) => selectedIds.has(o.id));
    if (targets.length === 0 || running) return;

    setRunning(true);
    setCompletedCount(0);
    setResults(null);

    const parallelChecks = targets.map(
      (onu) =>
        new Promise<BatchAuditResult>((resolve) => {
          const delayMs = 140 + Math.floor(Math.random() * 380);
          setTimeout(() => {
            const res = evaluateOnuBatchCheck(onu, ponMap.get(onu.ponPortId));
            setCompletedCount((c) => c + 1);
            resolve(res);
          }, delayMs);
        })
    );

    const allResults = await Promise.all(parallelChecks);
    // Sort degraded lines first for fast engineering triage
    allResults.sort((a, b) => {
      if (a.classification !== b.classification) {
        return a.classification === 'Degraded' ? -1 : 1;
      }
      return a.onu.onuIndex - b.onu.onuIndex;
    });

    setResults(allResults);
    setResultFilter('All');
    setRunning(false);
  };

  const summaryStats = useMemo(() => {
    if (!results || results.length === 0) return null;
    const healthy = results.filter((r) => r.classification === 'Healthy').length;
    const degraded = results.length - healthy;
    const latencies = results
      .map((r) => r.latencyMs)
      .filter((v): v is number => v !== null);
    const avgLatency =
      latencies.length > 0
        ? Number((latencies.reduce((s, v) => s + v, 0) / latencies.length).toFixed(1))
        : null;
    const signals = results
      .map((r) => r.actualRxDbm)
      .filter((v): v is number => v !== null);
    const avgRx =
      signals.length > 0
        ? Number((signals.reduce((s, v) => s + v, 0) / signals.length).toFixed(2))
        : null;

    return {
      total: results.length,
      healthy,
      degraded,
      healthyPct: ((healthy / results.length) * 100).toFixed(1),
      degradedPct: ((degraded / results.length) * 100).toFixed(1),
      avgLatency,
      avgRx,
    };
  }, [results]);

  const visibleResults = useMemo(() => {
    if (!results) return [];
    if (resultFilter === 'All') return results;
    return results.filter((r) => r.classification === resultFilter);
  }, [results, resultFilter]);

  const handleExportCsv = () => {
    if (!results || results.length === 0) return;
    const headers = [
      'PON Port',
      'ONU Index',
      'ONU Name',
      'MAC',
      'Line Health',
      'Ping Status',
      'Latency (ms)',
      'Ping Loss (%)',
      'Actual Rx (dBm)',
      'Expected Rx (dBm)',
      'Extra Loss (dB)',
      'CRC Errors',
      'Diagnosis Reason',
    ];
    const rows = results.map((r) => [
      r.onu.ponPortId,
      r.onu.onuIndex,
      `"${r.onu.name.replace(/"/g, '""')}"`,
      r.onu.mac,
      r.classification,
      r.pingStatus,
      r.latencyMs ?? 'Timeout',
      r.pingLossPct,
      r.actualRxDbm ?? 'LOS',
      r.expectedRxDbm,
      r.extraLossDb ?? '-',
      r.onu.crcErrors,
      `"${r.reason.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `olt_batch_fiber_audit_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Control & Multi-ONU Selector Header */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Wifi className="w-4 h-4 text-cyan-400" />
              <h2 className="text-base font-semibold text-white">
                Batch Fiber & Signal Audit (একসাথে একাধিক ONU-র Ping / Latency / Signal পরীক্ষা)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              একাধিক ONU নির্বাচন করে একসাথে প্যারালাল Ping, RTT Latency ও Optical Signal পরীক্ষা চালান এবং Healthy বনাম Degraded লাইন আলাদা করুন
            </p>
          </div>

          <button
            type="button"
            disabled={selectedIds.size === 0 || running}
            onClick={handleRunBatchAudit}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-semibold text-white cursor-pointer shrink-0"
          >
            {running ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  Running Parallel Checks ({completedCount}/{selectedIds.size})...
                </span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Run Batch Audit ({selectedIds.size} ONUs)</span>
              </>
            )}
          </button>
        </div>

        {/* Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-[#28205C]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ponFilter}
              onChange={(e) => setPonFilter(e.target.value)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white"
            >
              <option value="All">All 4 PON ({onus.length})</option>
              {['PON1', 'PON2', 'PON3', 'PON4'].map((p) => (
                <option key={p} value={p}>
                  {p} ({onus.filter((o) => o.ponPortId === p).length})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={selectFirst25}
              className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
            >
              First 25
            </button>
            <button
              type="button"
              onClick={selectFaultyOrWeak}
              className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/35 cursor-pointer"
            >
              Select Alarm / Weak Lines
            </button>
            <button
              type="button"
              onClick={selectFiltered}
              className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/35 cursor-pointer"
            >
              Select Visible ({filteredOnus.length})
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="px-2.5 py-1.5 rounded-lg bg-[#110C2E] hover:bg-white/[0.06] text-[#9E97C8] border border-[#2D2468] cursor-pointer"
            >
              Clear ({selectedIds.size})
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter ONU name, MAC, area..."
              className="w-56 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#7870A6]"
            />
          </div>
        </div>

        {/* Multi-ONU Checklist Grid */}
        <div className="max-h-60 overflow-y-auto rounded-lg bg-[#110C2E] border border-[#2B2261] p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {filteredOnus.slice(0, 120).map((o) => {
            const checked = selectedIds.has(o.id);
            const isWeak = o.status !== 'Online' || (o.rxPowerDbm !== null && o.rxPowerDbm < -25);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggleOne(o.id)}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  checked
                    ? 'bg-[#221A57] border-cyan-400/55 text-white'
                    : 'bg-[#181242]/70 border-[#28205C] text-[#C4BEE8] hover:border-[#41368C]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-[#6B629E] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      {o.ponPortId}/{o.onuIndex} · {o.name}
                    </div>
                    <div className="font-mono text-[10.5px] text-[#9E97C8] truncate">{o.mac}</div>
                  </div>
                </div>
                <span
                  className={`font-mono text-[11px] shrink-0 tabular-nums ${
                    isWeak ? 'text-rose-400 font-semibold' : 'text-emerald-300'
                  }`}
                >
                  {o.rxPowerDbm !== null ? `${o.rxPowerDbm} dBm` : o.status}
                </span>
              </button>
            );
          })}
          {filteredOnus.length > 120 && (
            <div className="sm:col-span-2 lg:col-span-3 text-center text-[11px] text-[#9E97C8] py-1">
              Showing first 120 matching ONUs — use PON filter or search, or click “Select Visible ({filteredOnus.length})” to audit all.
            </div>
          )}
        </div>
      </div>

      {/* Summary KPI Cards + Results Table */}
      {results && summaryStats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
              <div className="text-[#9E97C8]">Audited Lines</div>
              <div className="text-xl font-mono font-semibold text-white tabular-nums mt-1">
                {summaryStats.total} ONUs
              </div>
              <div className="text-[11px] text-cyan-300 mt-0.5">Parallel Ping + Signal</div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-emerald-500/40 p-4">
              <div className="text-emerald-300">Healthy Lines</div>
              <div className="text-xl font-mono font-semibold text-emerald-300 tabular-nums mt-1">
                {summaryStats.healthy}{' '}
                <span className="text-xs font-normal">({summaryStats.healthyPct}%)</span>
              </div>
              <div className="text-[11px] text-[#9E97C8] mt-0.5">0% Loss · Optimal Rx</div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-rose-500/40 p-4">
              <div className="text-rose-300">Degraded Lines</div>
              <div className="text-xl font-mono font-semibold text-rose-400 tabular-nums mt-1">
                {summaryStats.degraded}{' '}
                <span className="text-xs font-normal">({summaryStats.degradedPct}%)</span>
              </div>
              <div className="text-[11px] text-[#9E97C8] mt-0.5">Needs Technician Check</div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
              <div className="text-[#9E97C8]">Avg Latency / Avg Rx</div>
              <div className="text-xl font-mono font-semibold text-cyan-300 tabular-nums mt-1">
                {summaryStats.avgLatency !== null ? `${summaryStats.avgLatency} ms` : 'Timeout'}
              </div>
              <div className="text-[11px] font-mono text-[#9E97C8] mt-0.5">
                Avg Rx: {summaryStats.avgRx !== null ? `${summaryStats.avgRx} dBm` : '--'}
              </div>
            </div>
          </div>

          {/* Healthy vs. Degraded Summary Table */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden">
            <div className="px-5 py-3.5 bg-[#140E38] border-b border-[#2D2468] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-white text-sm mr-2">
                  Batch Audit Summary Table
                </span>
                {(
                  [
                    { id: 'All', label: `All (${summaryStats.total})` },
                    { id: 'Degraded', label: `Degraded (${summaryStats.degraded})` },
                    { id: 'Healthy', label: `Healthy (${summaryStats.healthy})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setResultFilter(tab.id)}
                    className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                      resultFilter === tab.id
                        ? tab.id === 'Degraded'
                          ? 'bg-rose-600 text-white'
                          : tab.id === 'Healthy'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-violet-600 text-white'
                        : 'bg-[#110C2E] text-[#9E97C8] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                    <th className="py-2.5 px-4 whitespace-nowrap">PON / ONU</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">ONU & MAC</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Health</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Ping / Latency</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Rx Signal / Extra Loss</th>
                    <th className="py-2.5 px-4">Diagnosis Reason</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#251E58]">
                  {visibleResults.map((r) => (
                    <tr key={r.onu.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 px-4 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                        {r.onu.ponPortId} / {r.onu.onuIndex}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-white">{r.onu.name}</div>
                        <div className="text-[11px] font-mono text-[#9E97C8]">{r.onu.mac}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {r.classification === 'Healthy' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Healthy</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                            {r.pingStatus === 'Timeout' ? (
                              <XCircle className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                            )}
                            <span>Degraded</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono whitespace-nowrap tabular-nums">
                        <div
                          className={
                            r.pingStatus === 'Timeout'
                              ? 'text-rose-400 font-semibold'
                              : r.pingStatus === 'High Jitter'
                              ? 'text-amber-300 font-semibold'
                              : 'text-emerald-300'
                          }
                        >
                          {r.latencyMs !== null ? `${r.latencyMs} ms` : 'Timeout'}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8]">
                          {r.pingStatus} · {r.pingLossPct}% loss
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono whitespace-nowrap tabular-nums">
                        <div
                          className={
                            r.actualRxDbm === null || r.actualRxDbm < -25
                              ? 'text-rose-400 font-semibold'
                              : 'text-emerald-300'
                          }
                        >
                          {r.actualRxDbm !== null ? `${r.actualRxDbm.toFixed(2)} dBm` : 'LOS'}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8]">
                          Exp {r.expectedRxDbm} ·{' '}
                          {r.extraLossDb !== null && r.extraLossDb > 1.5 ? (
                            <span className="text-amber-300">-{r.extraLossDb} dB extra</span>
                          ) : (
                            'Loss OK'
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-[#DCD7F7] max-w-[260px]">{r.reason}</td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectSingleOnu(r.onu.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer"
                        >
                          <Activity className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {!results && !running && (
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-8 text-center text-xs text-[#9E97C8] space-y-2">
          <Radio className="w-6 h-6 text-cyan-400 mx-auto" />
          <div className="text-white font-medium text-sm">
            Ready for Parallel Batch Audit ({selectedIds.size} ONUs selected)
          </div>
          <p>
            উপরের তালিকা থেকে এক বা একাধিক ONU সিলেক্ট করে “Run Batch Audit” চাপুন — সবগুলো লাইনের Ping, Latency ও Optical Signal একসাথে চেক হয়ে Healthy বনাম Degraded টেবিল তৈরি হবে।
          </p>
        </div>
      )}
    </div>
  );
};
