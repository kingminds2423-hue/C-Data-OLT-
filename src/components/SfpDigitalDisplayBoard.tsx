import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Flame,
  Gauge,
  Layers,
  Maximize2,
  Network,
  Radio,
  Stethoscope,
  Thermometer,
  Zap,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OltPort, PonBandwidthSample, PonThresholdConfig } from '../types/olt';
import { getEffectivePonThreshold } from '../utils/ponThresholds';
import { isUplinkPort } from '../utils/uplinkTelemetry';
import { RxPowerSparkline } from './RxPowerSparkline';
import { PortAliasBar } from './PortAliasBar';

export interface SfpBoardSummaryItem {
  port: OltPort;
  downloadMbps: number;
  uploadMbps: number;
  totalMbps: number;
  ratedMbps: number;
  utilizationPct: number;
  activeCount: number;
  losCount: number;
  portOnusCount: number;
  maxLengthM: number;
  trunkLengthM?: number;
  avgLengthM?: number;
  sfpTxDbm?: number | null;
  oltRxDbm?: number | null;
  txIsEstimated?: boolean;
  roadExitDbm?: number | null;
  maxSingleTjLossDb: number;
  faultSpanCount: number;
  avgPingMs: number | null;
  avgPacketLossPct: number;
  hasIssue: boolean;
}

interface SfpDigitalDisplayBoardProps {
  sfpSummaries: SfpBoardSummaryItem[];
  ponHistory: PonBandwidthSample[];
  thresholds: PonThresholdConfig;
  selectedPortId: string;
  onSelectPortId: (portId: string) => void;
  onExpandPort?: (portId: string) => void;
  onDiagnosticsPort?: (portId: string) => void;
  onSaveAlias?: (portId: string, alias: string) => void;
  isStreaming: boolean;
  groupByRole?: boolean;
  showUplinkRole?: boolean;
  showAccessRole?: boolean;
}

type GroupFilter = 'ALL' | 'PON' | 'UPLINK' | 'UP' | 'ALERTS';
type SortMode = 'port' | 'bandwidth' | 'temp' | 'optical';
type TrendMode = 'all' | 'bandwidth' | 'optical' | 'temp';

interface PortStreamPoint {
  time: string;
  totalMbps: number;
  downMbps: number;
  upMbps: number;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  temperatureC: number | null;
}

interface OpticalSparkPoint {
  time: string;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
}

const REFRESH_INTERVAL_MS = 3500;
const THIRTY_MIN_MS = 30 * 60 * 1000;

function downsampleSeries<T>(items: T[], maxPoints: number): T[] {
  if (items.length <= maxPoints) return items;
  const step = (items.length - 1) / (maxPoints - 1);
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(items[Math.round(i * step)]);
  }
  return out;
}

function formatBw(mbps: number): { value: string; unit: string } {
  if (mbps >= 1000) {
    return { value: (mbps / 1000).toFixed(2), unit: 'Gbps' };
  }
  return { value: mbps.toFixed(1), unit: 'Mbps' };
}

export const SfpDigitalDisplayBoard: React.FC<SfpDigitalDisplayBoardProps> = ({
  sfpSummaries,
  ponHistory,
  thresholds,
  selectedPortId,
  onSelectPortId,
  onExpandPort,
  onDiagnosticsPort,
  onSaveAlias,
  isStreaming,
  groupByRole = true,
  showUplinkRole = true,
  showAccessRole = true,
}) => {
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('port');
  const [trendMode, setTrendMode] = useState<TrendMode>('all');
  const [extraSamples, setExtraSamples] = useState<PonBandwidthSample[]>([]);
  const [lastRefreshLabel, setLastRefreshLabel] = useState<string>(() => {
    const latest = ponHistory[ponHistory.length - 1];
    if (latest?.time) return latest.time;
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
      2,
      '0'
    )}:${String(d.getSeconds()).padStart(2, '0')}`;
  });

  const lastHistorySigRef = useRef<string>('');
  const lastHistoryUpdateAtRef = useRef<number>(Date.now());

  // Sync directly with upstream ponTrafficHistory updates from App.tsx (3.5s interval)
  useEffect(() => {
    const latest = ponHistory[ponHistory.length - 1];
    const sig = latest ? `${ponHistory.length}-${latest.time}-${latest.timestampMs ?? 0}` : '0';
    if (sig !== lastHistorySigRef.current) {
      lastHistorySigRef.current = sig;
      lastHistoryUpdateAtRef.current = Date.now();
      if (latest?.time) {
        setLastRefreshLabel(latest.time);
      }
      setExtraSamples([]);
    }
  }, [ponHistory]);

  // Guaranteed 3.5-second streaming refresh loop aligned with ponTrafficHistory polling
  useEffect(() => {
    if (!isStreaming || sfpSummaries.length === 0) return;

    const timer = setInterval(() => {
      const now = new Date();
      const tsMs = now.getTime();
      const clock = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      setLastRefreshLabel(clock);

      if (tsMs - lastHistoryUpdateAtRef.current >= REFRESH_INTERVAL_MS - 150) {
        const perPon: PonBandwidthSample['perPon'] = {};
        const perSfp: NonNullable<PonBandwidthSample['perSfp']> = {};

        for (const s of sfpSummaries) {
          const isUp = s.port.status === 'Up';
          const down = isUp ? s.downloadMbps : 0;
          const up = isUp ? s.uploadMbps : 0;
          const total = Number((down + up).toFixed(1));
          if (s.port.group === 'PON') {
            perPon[s.port.id] = { downMbps: down, upMbps: up, totalMbps: total };
          }
          perSfp[s.port.id] = {
            txPowerDbm: s.port.txPowerDbm ?? s.sfpTxDbm ?? null,
            rxPowerDbm: s.port.rxPowerDbm ?? s.oltRxDbm ?? null,
            temperatureC: s.port.temperatureC,
            downMbps: down,
            upMbps: up,
            totalMbps: total,
          };
        }

        setExtraSamples((prev) => [
          ...prev.slice(-24),
          { time: clock, timestampMs: tsMs, perPon, perSfp },
        ]);
      }
    }, REFRESH_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [isStreaming, sfpSummaries]);

  const fullMergedHistory = useMemo(() => {
    const merged =
      extraSamples.length > 0 ? [...ponHistory, ...extraSamples] : ponHistory;
    if (merged.length === 0) return merged;
    const latestTs = merged[merged.length - 1]?.timestampMs ?? Date.now();
    const cutoff = latestTs - THIRTY_MIN_MS;
    const within30m = merged.filter((s) => (s.timestampMs ?? latestTs) >= cutoff);
    return within30m.length > 0 ? within30m : merged;
  }, [ponHistory, extraSamples]);

  const effectiveHistory = useMemo(() => {
    return fullMergedHistory.slice(-24);
  }, [fullMergedHistory]);

  // Map every SFP port's Recharts series, 30-min optical sparkline, & snapshot directly from ponTrafficHistory
  const enrichedTiles = useMemo(() => {
    const sparkHistory = downsampleSeries(fullMergedHistory, 72);

    return sfpSummaries.map((s) => {
      const { port } = s;
      const isUp = port.status === 'Up';
      const fallbackRxDbm = port.rxPowerDbm ?? s.oltRxDbm ?? null;
      const fallbackTxDbm = port.txPowerDbm ?? s.sfpTxDbm ?? null;

      const series: PortStreamPoint[] =
        effectiveHistory.length > 0
          ? effectiveHistory.map((sample) => {
              const ponPt = sample.perPon[port.id];
              const sfpPt = sample.perSfp?.[port.id];

              const downMbps = isUp
                ? ponPt?.downMbps ?? sfpPt?.downMbps ?? s.downloadMbps
                : 0;
              const upMbps = isUp
                ? ponPt?.upMbps ?? sfpPt?.upMbps ?? s.uploadMbps
                : 0;
              const totalMbps = isUp
                ? ponPt?.totalMbps ??
                  sfpPt?.totalMbps ??
                  Number((downMbps + upMbps).toFixed(1))
                : 0;

              return {
                time: sample.time,
                totalMbps: Number(totalMbps.toFixed(1)),
                downMbps: Number(downMbps.toFixed(1)),
                upMbps: Number(upMbps.toFixed(1)),
                rxPowerDbm: isUp
                  ? sfpPt?.rxPowerDbm ?? fallbackRxDbm
                  : fallbackRxDbm,
                txPowerDbm: isUp
                  ? sfpPt?.txPowerDbm ?? fallbackTxDbm
                  : fallbackTxDbm,
                temperatureC: sfpPt?.temperatureC ?? port.temperatureC,
              };
            })
          : [
              {
                time: lastRefreshLabel,
                totalMbps: isUp ? s.totalMbps : 0,
                downMbps: isUp ? s.downloadMbps : 0,
                upMbps: isUp ? s.uploadMbps : 0,
                rxPowerDbm: fallbackRxDbm,
                txPowerDbm: fallbackTxDbm,
                temperatureC: port.temperatureC,
              },
            ];

      const optical30mSeries: OpticalSparkPoint[] =
        sparkHistory.length > 0
          ? sparkHistory.map((sample) => {
              const sfpPt = sample.perSfp?.[port.id];
              const rx = isUp ? sfpPt?.rxPowerDbm ?? fallbackRxDbm : null;
              const tx = isUp ? sfpPt?.txPowerDbm ?? fallbackTxDbm : null;
              return {
                time: sample.time,
                rxPowerDbm: rx !== null && Number.isFinite(rx) ? Number(rx.toFixed(2)) : null,
                txPowerDbm: tx !== null && Number.isFinite(tx) ? Number(tx.toFixed(2)) : null,
              };
            })
          : [
              {
                time: lastRefreshLabel,
                rxPowerDbm: isUp ? fallbackRxDbm : null,
                txPowerDbm: isUp ? fallbackTxDbm : null,
              },
            ];

      const validRx30m = optical30mSeries
        .map((pt) => pt.rxPowerDbm)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const minRx30m = validRx30m.length > 0 ? Math.min(...validRx30m) : null;
      const maxRx30m = validRx30m.length > 0 ? Math.max(...validRx30m) : null;
      const deltaRx30m =
        validRx30m.length >= 2
          ? Number((validRx30m[validRx30m.length - 1] - validRx30m[0]).toFixed(2))
          : null;

      const latest = series[series.length - 1];
      const eff = getEffectivePonThreshold(thresholds, port.id);
      const utilPct = Math.min(
        100,
        Number(((latest.totalMbps / s.ratedMbps) * 100).toFixed(1))
      );
      const rxLow =
        isUp && latest.rxPowerDbm !== null && latest.rxPowerDbm < eff.minRxDbm;
      const rxCrit =
        isUp && latest.rxPowerDbm !== null && latest.rxPowerDbm < eff.minRxDbm - 4;
      const tempHigh = latest.temperatureC !== null && latest.temperatureC >= 65;
      const tempWarm =
        latest.temperatureC !== null &&
        latest.temperatureC >= 55 &&
        latest.temperatureC < 65;

      return {
        ...s,
        fallbackRxDbm,
        fallbackTxDbm,
        series,
        optical30mSeries,
        minRx30m,
        maxRx30m,
        deltaRx30m,
        latest,
        eff,
        utilPct,
        rxLow,
        rxCrit,
        tempHigh,
        tempWarm,
        anyAlert: Boolean(s.hasIssue || rxLow || tempHigh || !isUp),
      };
    });
  }, [sfpSummaries, fullMergedHistory, effectiveHistory, thresholds, lastRefreshLabel]);

  const boardTotals = useMemo(() => {
    const upCount = enrichedTiles.filter((t) => t.port.status === 'Up').length;
    const ponTiles = enrichedTiles.filter((t) => t.port.group === 'PON');
    const bwSource = ponTiles.length > 0 ? ponTiles : enrichedTiles;
    const totalDl = bwSource.reduce((a, t) => a + t.latest.downMbps, 0);
    const totalUl = bwSource.reduce((a, t) => a + t.latest.upMbps, 0);
    const totalBw = totalDl + totalUl;
    const temps = enrichedTiles
      .map((t) => t.latest.temperatureC)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const maxTemp = temps.length > 0 ? Math.max(...temps) : null;
    const alertCount = enrichedTiles.filter((t) => t.anyAlert).length;
    return {
      upCount,
      totalCount: enrichedTiles.length,
      totalDl,
      totalUl,
      totalBw,
      maxTemp,
      alertCount,
    };
  }, [enrichedTiles]);

  const displayedTiles = useMemo(() => {
    const filtered = enrichedTiles.filter((t) => {
      const isUplink = isUplinkPort(t.port);
      if (isUplink && !showUplinkRole) return false;
      if (!isUplink && !showAccessRole) return false;
      if (groupFilter === 'PON') return t.port.group === 'PON';
      if (groupFilter === 'UPLINK') return isUplink;
      if (groupFilter === 'UP') return t.port.status === 'Up';
      if (groupFilter === 'ALERTS') return t.anyAlert;
      return true;
    });

    if (sortMode === 'bandwidth') {
      return [...filtered].sort((a, b) => b.latest.totalMbps - a.latest.totalMbps);
    }
    if (sortMode === 'temp') {
      return [...filtered].sort(
        (a, b) => (b.latest.temperatureC ?? -99) - (a.latest.temperatureC ?? -99)
      );
    }
    if (sortMode === 'optical') {
      return [...filtered].sort(
        (a, b) => (a.latest.rxPowerDbm ?? 99) - (b.latest.rxPowerDbm ?? 99)
      );
    }
    return filtered;
  }, [enrichedTiles, showUplinkRole, showAccessRole, groupFilter, sortMode]);

  const uplinkGroupedTiles = useMemo(
    () => displayedTiles.filter((t) => isUplinkPort(t.port)),
    [displayedTiles]
  );

  const accessGroupedTiles = useMemo(
    () => displayedTiles.filter((t) => !isUplinkPort(t.port)),
    [displayedTiles]
  );

  const aggTotalDisp = formatBw(boardTotals.totalBw);

  return (
    <section
      aria-label="SFP Streaming Digital Display Grid"
      className="space-y-3.5"
    >
      {/* Grid Controls & Streaming Sync Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-400" />
              <span>Fiber SFP Streaming Digital Display Grid</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-cyan-300">
              {isStreaming ? '3.5s Live Sync' : 'Stream Paused'} · {effectiveHistory.length} pts
            </span>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#9E97C8] flex flex-wrap items-center gap-2">
            <span className="text-emerald-300">
              {boardTotals.upCount}/{boardTotals.totalCount} Links Up
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300">
              Agg: {aggTotalDisp.value} {aggTotalDisp.unit}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              DL {boardTotals.totalDl.toFixed(1)} / UL {boardTotals.totalUl.toFixed(1)} Mbps
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Peak Temp: {boardTotals.maxTemp !== null ? `${boardTotals.maxTemp.toFixed(1)}°C` : '--'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Sync {lastRefreshLabel}</span>
            {selectedPortId !== 'ALL' && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectPortId('ALL')}
                  className="text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                >
                  Focused: {selectedPortId} (Show All)
                </button>
              </>
            )}
          </div>
        </div>

        {/* Trend Channel Mode + Filter + Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Card Recharts trend mode"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]"
          >
            {(
              [
                { id: 'all', label: 'All Trends' },
                { id: 'bandwidth', label: 'BW (DL/UL)' },
                { id: 'optical', label: 'Optical dBm' },
                { id: 'temp', label: 'Temp °C' },
              ] as Array<{ id: TrendMode; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setTrendMode(mode.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  trendMode === mode.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            {(
              [
                { id: 'ALL', label: 'All SFPs' },
                { id: 'PON', label: 'PON' },
                { id: 'UPLINK', label: 'Uplinks' },
                { id: 'UP', label: 'Link Up' },
                { id: 'ALERTS', label: `Alerts (${boardTotals.alertCount})` },
              ] as Array<{ id: GroupFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGroupFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  groupFilter === tab.id
                    ? 'bg-cyan-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Sort SFP display board tiles"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="rounded-lg bg-[#0D0926] border border-[#2C2366] px-2.5 py-2 text-xs font-mono text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <option value="port">Sort: Port Order</option>
            <option value="bandwidth">Sort: Highest BW</option>
            <option value="temp">Sort: Highest Temp</option>
            <option value="optical">Sort: Weakest Rx</option>
          </select>
        </div>
      </div>

      {/* Recharts Streaming Digital Display Grid (Single Elevation) */}
      {(() => {
        const renderTileCard = (tile: (typeof displayedTiles)[number]) => {
          const { port, series, latest, utilPct, rxLow, rxCrit, tempHigh, tempWarm } = tile;
          const isSelected = selectedPortId === port.id;
          const isUp = port.status === 'Up';
          const isUplink = isUplinkPort(port);
          const totDisp = formatBw(latest.totalMbps);
          const gradId = `sfp-bw-${port.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

          const opticalColor = !isUp
            ? 'text-slate-400'
            : rxCrit
            ? 'text-rose-300'
            : rxLow
            ? 'text-amber-300'
            : 'text-emerald-300';

          const opticalLabel = !isUp
            ? 'No Signal'
            : rxCrit
            ? 'Crit Low'
            : rxLow
            ? 'Low Rx'
            : 'Normal';

          const tempColor = tempHigh
            ? 'text-rose-300'
            : tempWarm
            ? 'text-amber-300'
            : 'text-cyan-200';

          const tempLabel = tempHigh ? 'High Temp' : tempWarm ? 'Warm' : 'Nominal';

          const tileBorder = isSelected
            ? 'border-cyan-400/90 ring-1 ring-cyan-400/30 bg-[#120D35]'
            : !isUp || rxCrit || tempHigh
            ? 'border-rose-500/50 hover:border-rose-400/75 bg-[#09061A]'
            : rxLow || tempWarm
            ? 'border-amber-500/45 hover:border-amber-400/70 bg-[#09061A]'
            : 'border-[#2C2366] hover:border-[#493BA8] bg-[#09061A]';

          return (
            <div key={port.id} className="flex flex-col gap-1.5 min-w-0">
              {onSaveAlias && <PortAliasBar port={port} onSaveAlias={onSaveAlias} />}
              <article
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors flex-1 ${tileBorder}`}
              >
                {/* Row 1: Port Identity, Role Tag, Link Status & Action Buttons */}
                <div className="flex items-start justify-between gap-2 w-full">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectPortId(isSelected ? 'ALL' : port.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-sm font-bold text-white tracking-tight truncate">
                        {port.id}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold uppercase tracking-wide shrink-0 border ${
                          isUplink
                            ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                            : 'bg-violet-500/15 text-violet-200 border-violet-400/35'
                        }`}
                      >
                        {isUplink ? 'Uplink' : 'Access'}
                      </span>
                    </div>
                    {port.alias && (
                      <div className="font-sans text-[11px] font-medium text-cyan-300 truncate mt-0.5">
                        {port.alias}
                      </div>
                    )}
                    <div className="text-[11px] font-mono text-[#9E97C8] truncate">
                      {port.slotPort} · {port.speed}
                    </div>
                  </button>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div
                      className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold ${
                        isUp ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {isUp ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Radio className="w-3.5 h-3.5" />
                      )}
                      <span>{isUp ? 'LINK UP' : port.status.toUpperCase()}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {onDiagnosticsPort && (
                        <button
                          type="button"
                          onClick={() => onDiagnosticsPort(port.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18224D] hover:bg-[#233270] text-emerald-200 border border-emerald-500/40 text-[10.5px] font-semibold cursor-pointer transition-colors"
                        >
                          <Stethoscope className="w-2.5 h-2.5" />
                          <span>Diagnostics</span>
                        </button>
                      )}
                      {onExpandPort && (
                        <button
                          type="button"
                          onClick={() => onExpandPort(port.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1F184D] hover:bg-[#2C2366] text-cyan-200 border border-[#3E3394] text-[10.5px] font-semibold cursor-pointer transition-colors"
                        >
                          <Maximize2 className="w-2.5 h-2.5" />
                          <span>Expand</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Row 2: Live Digital Total Bandwidth (DL / UL) Readout */}
                <div className="border-t border-[#1D1646] pt-2.5 space-y-1.5 w-full">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9E97C8]">
                    <span>Total Bandwidth</span>
                    <span className="tabular-nums text-cyan-300">
                      {utilPct}% of {(tile.ratedMbps / 1000).toFixed(1)}G
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <div className="flex items-baseline gap-1 min-w-0">
                      <span className="text-2xl font-bold text-cyan-300 tracking-tight">
                        {totDisp.value}
                      </span>
                      <span className="text-[11px] font-semibold text-cyan-400/80 uppercase">
                        {totDisp.unit}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-0.5 text-emerald-300 font-semibold">
                        <ArrowDown className="w-3 h-3" />
                        {latest.downMbps.toFixed(1)}M
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                        <ArrowUp className="w-3 h-3" />
                        {latest.upMbps.toFixed(1)}M
                      </span>
                    </div>
                  </div>

                  {/* Utilization Bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#1C1647] overflow-hidden">
                    <div
                      className={`h-full transition-transform duration-200 origin-left ${
                        utilPct >= 85
                          ? 'bg-rose-400'
                          : utilPct >= 65
                          ? 'bg-amber-400'
                          : 'bg-cyan-400'
                      }`}
                      style={{
                        transform: `scaleX(${Math.max(0.02, Math.min(1, utilPct / 100))})`,
                      }}
                    />
                  </div>
                </div>

                {/* Row 3: Embedded Recharts Live Trend Chart mapped from ponTrafficHistory */}
                <div className="border-t border-[#1D1646] pt-2 w-full">
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#8B83B8] mb-1">
                    <span>
                      {trendMode === 'all'
                        ? 'BW (M) · Rx (dBm) · Temp (°C)'
                        : trendMode === 'bandwidth'
                        ? 'Total / DL / UL (Mbps)'
                        : trendMode === 'optical'
                        ? 'OLT Rx / SFP Tx (dBm)'
                        : 'Module Temp (°C)'}
                    </span>
                    <span className="tabular-nums">{series[series.length - 1]?.time}</span>
                  </div>
                  <div className="h-[116px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={series}
                        margin={{ top: 4, right: 2, left: 0, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.38} />
                            <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="2 3" stroke="#1B1540" vertical={false} />
                        <XAxis
                          dataKey="time"
                          hide
                        />
                        <YAxis
                          yAxisId="bw"
                          domain={[0, 'auto']}
                          hide={trendMode === 'optical' || trendMode === 'temp'}
                          width={34}
                          tick={{ fill: '#7B73A8', fontSize: 9, fontFamily: 'monospace' }}
                          stroke="#251E58"
                        />
                        <YAxis
                          yAxisId="dbm"
                          orientation={trendMode === 'optical' ? 'left' : 'right'}
                          domain={[-35, 10]}
                          hide={trendMode === 'all' || trendMode === 'bandwidth' || trendMode === 'temp'}
                          width={34}
                          tick={{ fill: '#6EE7B7', fontSize: 9, fontFamily: 'monospace' }}
                          stroke="#251E58"
                        />
                        <YAxis
                          yAxisId="temp"
                          orientation="right"
                          domain={[20, 80]}
                          hide={trendMode !== 'temp'}
                          width={30}
                          tick={{ fill: '#FDBA74', fontSize: 9, fontFamily: 'monospace' }}
                          stroke="#251E58"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0D0926',
                            borderColor: '#3B3085',
                            borderRadius: '8px',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                            padding: '6px 8px',
                          }}
                          labelStyle={{ color: '#C4BEE8', marginBottom: 2 }}
                        />
                        {(trendMode === 'all' || trendMode === 'bandwidth') && (
                          <>
                            <Area
                              yAxisId="bw"
                              type="monotone"
                              dataKey="totalMbps"
                              name="Total BW (Mbps)"
                              stroke="#06B6D4"
                              strokeWidth={1.8}
                              fill={`url(#${gradId})`}
                              isAnimationActive={false}
                            />
                            <Line
                              yAxisId="bw"
                              type="monotone"
                              dataKey="downMbps"
                              name="DL (Mbps)"
                              stroke="#10B981"
                              strokeWidth={1.4}
                              dot={false}
                              isAnimationActive={false}
                            />
                            <Line
                              yAxisId="bw"
                              type="monotone"
                              dataKey="upMbps"
                              name="UL (Mbps)"
                              stroke="#F59E0B"
                              strokeWidth={1.3}
                              dot={false}
                              isAnimationActive={false}
                            />
                          </>
                        )}
                        {(trendMode === 'all' || trendMode === 'optical') && (
                          <>
                            <Line
                              yAxisId="dbm"
                              type="monotone"
                              dataKey="rxPowerDbm"
                              name="OLT Rx (dBm)"
                              stroke="#A855F7"
                              strokeWidth={1.7}
                              dot={false}
                              connectNulls
                              isAnimationActive={false}
                            />
                            {trendMode === 'optical' && (
                              <Line
                                yAxisId="dbm"
                                type="monotone"
                                dataKey="txPowerDbm"
                                name="SFP Tx (dBm)"
                                stroke="#10B981"
                                strokeWidth={1.6}
                                dot={false}
                                connectNulls
                                isAnimationActive={false}
                              />
                            )}
                          </>
                        )}
                        {(trendMode === 'all' || trendMode === 'temp') && (
                          <Line
                            yAxisId="temp"
                            type="monotone"
                            dataKey="temperatureC"
                            name="Temp (°C)"
                            stroke="#FB923C"
                            strokeWidth={1.6}
                            strokeDasharray={trendMode === 'all' ? '3 2' : undefined}
                            dot={false}
                            connectNulls
                            isAnimationActive={false}
                          />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Row 4: Optical Power & Temperature Digital Cells + 30m Optical Sparkline */}
                <div className="pt-2 border-t border-[#1D1646] space-y-2.5 w-full">
                  <div className="grid grid-cols-2 gap-3 w-full">
                    <div className="space-y-0.5 pr-2 border-r border-[#1D1646]">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#9E97C8]">
                        <span>Rx (রিসিভ) / রোডে বের</span>
                        <Zap className="w-3 h-3 text-emerald-400" />
                      </div>
                      <div className={`font-mono tabular-nums text-sm font-bold ${opticalColor}`}>
                        {latest.rxPowerDbm !== null && isUp
                          ? `${latest.rxPowerDbm.toFixed(1)} dBm`
                          : '--'}
                      </div>
                      {(() => {
                        const roadOut =
                          tile.roadExitDbm !== undefined && tile.roadExitDbm !== null
                            ? tile.roadExitDbm
                            : isUp && latest.txPowerDbm !== null
                            ? Number((latest.txPowerDbm - 0.5).toFixed(2))
                            : null;
                        return (
                          <div className="font-mono tabular-nums text-[10px] text-[#8B83B8] space-y-0.5">
                            <div className="flex items-center justify-between gap-1">
                              <span>
                                Tx{' '}
                                <span className="text-slate-200">
                                  {latest.txPowerDbm !== null && isUp
                                    ? `${latest.txPowerDbm > 0 ? '+' : ''}${latest.txPowerDbm.toFixed(1)}${
                                        tile.txIsEstimated ? ' (Est)' : ''
                                      }`
                                    : '--'}
                                </span>
                              </span>
                              <span className={opticalColor}>{opticalLabel}</span>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-cyan-300">
                              <span>রোড Out:</span>
                              <span className="font-semibold">
                                {roadOut !== null && isUp
                                  ? `${roadOut > 0 ? '+' : ''}${roadOut.toFixed(2)} dBm`
                                  : '--'}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="space-y-0.5 pl-1">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#9E97C8]">
                        <span>Temperature</span>
                        {tempHigh ? (
                          <Flame className="w-3 h-3 text-rose-400" />
                        ) : (
                          <Thermometer className="w-3 h-3 text-amber-400" />
                        )}
                      </div>
                      <div className={`font-mono tabular-nums text-sm font-bold ${tempColor}`}>
                        {latest.temperatureC !== null
                          ? `${latest.temperatureC.toFixed(1)} °C`
                          : '--'}
                      </div>
                      <div className="font-mono tabular-nums text-[10.5px] text-[#8B83B8] flex items-center justify-between gap-1">
                        <span>{port.biasMa !== null ? `${port.biasMa.toFixed(1)} mA` : '--'}</span>
                        <span className={tempColor}>{tempLabel}</span>
                      </div>
                    </div>
                  </div>

                  {/* Last 30m RX & TX Optical Power Sparkline */}
                  <RxPowerSparkline
                    portId={port.id}
                    isUp={isUp}
                    series={tile.optical30mSeries}
                    fallbackRxDbm={tile.fallbackRxDbm}
                    fallbackTxDbm={tile.fallbackTxDbm}
                    minRxThresholdDbm={tile.eff.minRxDbm}
                    minTxThresholdDbm={port.group === 'PON' ? 1.5 : -8.5}
                    label="30m RX / TX"
                    isLive={isStreaming}
                  />
                </div>

                {/* Row 5: Ping, Length, LOS & TG-TG Fault Footer */}
                <div className="pt-2 border-t border-[#1D1646] space-y-1 text-[10.5px] font-mono tabular-nums text-[#9E97C8] w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={
                        tile.avgPingMs === null
                          ? 'text-rose-300'
                          : tile.avgPingMs > 18 || tile.avgPacketLossPct > 1
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      Ping{' '}
                      {tile.avgPingMs !== null ? `${tile.avgPingMs}ms` : 'Timeout'}
                      {tile.avgPacketLossPct > 0 ? ` (${tile.avgPacketLossPct}%)` : ''}
                    </span>
                    <span
                      className={
                        tile.losCount > 0 || tile.faultSpanCount > 0
                          ? 'text-rose-300 font-semibold'
                          : 'text-[#9E97C8]'
                      }
                    >
                      {port.group === 'PON' ? `LOS ${tile.losCount} · ` : ''}TG{' '}
                      {tile.faultSpanCount > 0
                        ? `${tile.faultSpanCount} Fault`
                        : `-${tile.maxSingleTjLossDb.toFixed(2)}dB`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {port.group === 'PON'
                        ? `ONU ${tile.activeCount}/${tile.portOnusCount}`
                        : `Uplink · CRC ${port.crcErrors} / Drop ${port.dropErrors}`}
                    </span>
                    <span className="inline-flex items-center gap-1 text-cyan-200">
                      <Activity className="w-3 h-3 text-cyan-400" />
                      <span>
                        {tile.trunkLengthM && tile.trunkLengthM > 0
                          ? `Trunk ${tile.trunkLengthM.toLocaleString()}m`
                          : tile.maxLengthM > 0
                          ? `Max ${tile.maxLengthM.toLocaleString()}m`
                          : 'Len --'}
                        {tile.avgLengthM && tile.avgLengthM > 0 && tile.avgLengthM !== tile.maxLengthM
                          ? ` · Avg ${tile.avgLengthM}m`
                          : ''}
                      </span>
                    </span>
                  </div>
                  </div>
                </article>
              </div>
            );
        };

        if (displayedTiles.length === 0) {
          return (
            <div className="rounded-xl bg-[#0D0926] border border-[#2C2366] p-8 text-center text-xs text-[#9E97C8]">
              {!showUplinkRole && !showAccessRole
                ? 'Both Uplink and Access role categories are hidden. Enable at least one category checkbox above to view SFP cards.'
                : 'নির্বাচিত ফিল্টারে কোনো SFP পোর্ট পাওয়া যায়নি।'}
            </div>
          );
        }

        if (groupByRole) {
          return (
            <div className="space-y-4">
              {showUplinkRole && uplinkGroupedTiles.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 border-b border-[#251E58] pb-2">
                    <div className="flex items-center gap-2">
                      <Network className="w-4 h-4 text-cyan-400" />
                      <h3 className="text-xs sm:text-sm font-semibold text-white tracking-tight">
                        Uplink Role SFPs
                      </h3>
                      <span className="text-[11px] font-mono text-cyan-300">
                        Core / Trunk ({uplinkGroupedTiles.filter((t) => t.port.status === 'Up').length}/
                        {uplinkGroupedTiles.length} Up)
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#9E97C8]">
                      GE_SFP · XGE
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                    {uplinkGroupedTiles.map(renderTileCard)}
                  </div>
                </div>
              )}

              {showAccessRole && accessGroupedTiles.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 border-b border-[#251E58] pb-2">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-violet-400" />
                      <h3 className="text-xs sm:text-sm font-semibold text-white tracking-tight">
                        Access Role SFPs (PON)
                      </h3>
                      <span className="text-[11px] font-mono text-violet-300">
                        Subscriber Distribution (
                        {accessGroupedTiles.filter((t) => t.port.status === 'Up').length}/
                        {accessGroupedTiles.length} Up)
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#9E97C8]">
                      PON1–PON4
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
                    {accessGroupedTiles.map(renderTileCard)}
                  </div>
                </div>
              )}
            </div>
          );
        }

        return (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {displayedTiles.map(renderTileCard)}
          </div>
        );
      })()}
    </section>
  );
};
