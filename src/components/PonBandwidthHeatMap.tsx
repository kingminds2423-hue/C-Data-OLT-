import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Flame,
  Sliders,
  Thermometer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { OltPort, PonBandwidthSample } from '../types/olt';

export interface PonHeatPortItem {
  port: OltPort;
  downMbps: number;
  upMbps: number;
  aggregateMbps: number;
  thresholdMaxMbps: number;
  capMbps: number;
  onlineCount: number;
  totalOnuCount: number;
  mbpsExceeded: boolean;
  hasSfpIssue: boolean;
}

interface PonBandwidthHeatMapProps {
  items: PonHeatPortItem[];
  ponHistory: PonBandwidthSample[];
  onSelectPort: (portId: string) => void;
  onNavigateToOnuPon: (ponId: string) => void;
  onOpenThresholdSettings: () => void;
}

type HeatMetricMode = 'total' | 'down' | 'up';
type HeatFilterMode = 'all' | 'hot';
type HeatSortMode = 'port' | 'hottest';

interface RgbStop {
  pct: number;
  r: number;
  g: number;
  b: number;
}

const HEAT_STOPS: RgbStop[] = [
  { pct: 0, r: 16, g: 185, b: 129 },   // Emerald 500
  { pct: 45, r: 52, g: 211, b: 153 },  // Emerald 400
  { pct: 65, r: 234, g: 179, b: 8 },   // Yellow 500
  { pct: 80, r: 245, g: 158, b: 11 },  // Amber 500
  { pct: 92, r: 249, g: 115, b: 22 },  // Orange 500
  { pct: 100, r: 225, g: 29, b: 72 },  // Rose 600
];

function interpolateHeatRgb(pct: number): { r: number; g: number; b: number } {
  const clamped = Math.max(0, Math.min(100, pct));
  for (let i = 0; i < HEAT_STOPS.length - 1; i++) {
    const start = HEAT_STOPS[i];
    const end = HEAT_STOPS[i + 1];
    if (clamped >= start.pct && clamped <= end.pct) {
      const span = Math.max(1, end.pct - start.pct);
      const t = (clamped - start.pct) / span;
      return {
        r: Math.round(start.r + (end.r - start.r) * t),
        g: Math.round(start.g + (end.g - start.g) * t),
        b: Math.round(start.b + (end.b - start.b) * t),
      };
    }
  }
  const last = HEAT_STOPS[HEAT_STOPS.length - 1];
  return { r: last.r, g: last.g, b: last.b };
}

function getHeatTier(pct: number, isPortUp: boolean): {
  label: string;
  textClass: string;
  rgb: { r: number; g: number; b: number };
  tileGradient: string;
  borderColor: string;
  cellBackground: string;
  barGradient: string;
} {
  if (!isPortUp) {
    return {
      label: 'Port Down',
      textClass: 'text-slate-300',
      rgb: { r: 71, g: 85, b: 105 },
      tileGradient: 'linear-gradient(135deg, rgba(30,41,59,0.75) 0%, rgba(15,23,42,0.92) 100%)',
      borderColor: 'rgba(100,116,139,0.45)',
      cellBackground: 'rgba(51,65,85,0.45)',
      barGradient: 'linear-gradient(90deg, #475569 0%, #64748b 100%)',
    };
  }

  const rgb = interpolateHeatRgb(pct);
  const nextRgb = interpolateHeatRgb(Math.min(100, pct + 14));
  const bgAlphaTop = pct >= 85 ? 0.34 : pct >= 70 ? 0.27 : 0.18;
  const bgAlphaBottom = pct >= 85 ? 0.16 : 0.08;
  const borderAlpha = pct >= 100 ? 0.85 : pct >= 70 ? 0.68 : 0.42;
  const cellAlpha = Math.max(0.24, Math.min(0.92, 0.24 + (Math.min(100, pct) / 100) * 0.68));

  let label = 'Normal';
  let textClass = 'text-emerald-300';
  if (pct >= 100) {
    label = 'Over Limit';
    textClass = 'text-rose-200';
  } else if (pct >= 85) {
    label = 'Critical';
    textClass = 'text-orange-200';
  } else if (pct >= 70) {
    label = 'Approaching';
    textClass = 'text-amber-200';
  } else if (pct >= 50) {
    label = 'Moderate';
    textClass = 'text-lime-200';
  }

  return {
    label,
    textClass,
    rgb,
    tileGradient: `linear-gradient(135deg, rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${bgAlphaTop}) 0%, rgba(10, 16, 31, ${1 - bgAlphaBottom}) 100%)`,
    borderColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${borderAlpha})`,
    cellBackground: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${cellAlpha.toFixed(2)})`,
    barGradient: `linear-gradient(90deg, rgba(16,185,129,0.92) 0%, rgba(${rgb.r},${rgb.g},${rgb.b},0.95) 70%, rgba(${nextRgb.r},${nextRgb.g},${nextRgb.b},1) 100%)`,
  };
}

export const PonBandwidthHeatMap: React.FC<PonBandwidthHeatMapProps> = ({
  items,
  ponHistory,
  onSelectPort,
  onNavigateToOnuPon,
  onOpenThresholdSettings,
}) => {
  const [metricMode, setMetricMode] = useState<HeatMetricMode>('total');
  const [filterMode, setFilterMode] = useState<HeatFilterMode>('all');
  const [sortMode, setSortMode] = useState<HeatSortMode>('port');
  const [hoveredCell, setHoveredCell] = useState<{
    ponId: string;
    portLabel: string;
    time: string;
    mbps: number;
    downMbps: number;
    upMbps: number;
    thresholdMaxMbps: number;
    pct: number;
    isPortUp: boolean;
  } | null>(null);

  const recentSamples = useMemo(() => {
    const slice = ponHistory.slice(-24);
    if (slice.length > 0) return slice;
    return [
      {
        time: new Date().toTimeString().slice(0, 8),
        perPon: Object.fromEntries(
          items.map((item) => [
            item.port.id,
            {
              downMbps: item.downMbps,
              upMbps: item.upMbps,
              totalMbps: item.aggregateMbps,
            },
          ])
        ),
      },
    ];
  }, [ponHistory, items]);

  const latestSample = ponHistory.length > 0 ? ponHistory[ponHistory.length - 1] : null;

  const enrichedPorts = useMemo(() => {
    return items.map((item) => {
      const latestPt = latestSample?.perPon[item.port.id];
      const liveDown =
        item.port.status === 'Up' ? (latestPt ? latestPt.downMbps : item.downMbps) : 0;
      const liveUp =
        item.port.status === 'Up' ? (latestPt ? latestPt.upMbps : item.upMbps) : 0;
      const liveTotal =
        item.port.status === 'Up'
          ? Number((latestPt ? latestPt.totalMbps : item.aggregateMbps).toFixed(1))
          : 0;

      const selectedMbps =
        metricMode === 'down' ? liveDown : metricMode === 'up' ? liveUp : liveTotal;

      const safeLimit = Math.max(1, item.thresholdMaxMbps);
      const rawPct = (selectedMbps / safeLimit) * 100;
      const thresholdPct = Number(rawPct.toFixed(1));
      const headroomMbps = Number((safeLimit - selectedMbps).toFixed(1));

      // Compute short-window delta vs older samples in recent history
      let deltaMbps = 0;
      if (recentSamples.length >= 4 && item.port.status === 'Up') {
        const baselineWindow = recentSamples.slice(0, Math.min(4, recentSamples.length - 1));
        const baselineAvg =
          baselineWindow.reduce((sum, s) => {
            const pt = s.perPon[item.port.id];
            if (!pt) return sum;
            const v =
              metricMode === 'down' ? pt.downMbps : metricMode === 'up' ? pt.upMbps : pt.totalMbps;
            return sum + v;
          }, 0) / baselineWindow.length;
        deltaMbps = Number((selectedMbps - baselineAvg).toFixed(1));
      }

      const tier = getHeatTier(thresholdPct, item.port.status === 'Up');

      return {
        ...item,
        liveDown: Number(liveDown.toFixed(1)),
        liveUp: Number(liveUp.toFixed(1)),
        liveTotal,
        selectedMbps: Number(selectedMbps.toFixed(1)),
        thresholdPct,
        headroomMbps,
        deltaMbps,
        tier,
      };
    });
  }, [items, latestSample, metricMode, recentSamples]);

  const counts = useMemo(() => {
    let overLimit = 0;
    let approaching = 0;
    let normal = 0;
    for (const p of enrichedPorts) {
      if (p.port.status !== 'Up') continue;
      if (p.thresholdPct >= 100) overLimit++;
      else if (p.thresholdPct >= 70) approaching++;
      else normal++;
    }
    return {
      overLimit,
      approaching,
      hotTotal: overLimit + approaching,
      normal,
    };
  }, [enrichedPorts]);

  const displayedPorts = useMemo(() => {
    const filtered =
      filterMode === 'hot'
        ? enrichedPorts.filter((p) => p.port.status === 'Up' && p.thresholdPct >= 70)
        : enrichedPorts;

    if (sortMode === 'hottest') {
      return [...filtered].sort((a, b) => b.thresholdPct - a.thresholdPct);
    }
    return filtered;
  }, [enrichedPorts, filterMode, sortMode]);

  return (
    <section
      aria-label="Real-time PON port bandwidth threshold heat map"
      className="preserve-dark-surface rounded-xl bg-[#0D1426] border border-[#1E293B] p-4 sm:p-5 space-y-4 text-slate-100"
    >
      {/* Header & Interactive Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-white">
              PON Port Real-Time Bandwidth Heat Map
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 tabular-nums">
            <span>{enrichedPorts.length} PON Ports Monitored</span>
            <span aria-hidden="true">·</span>
            <span className={counts.overLimit > 0 ? 'text-rose-300 font-semibold' : 'text-slate-300'}>
              {counts.overLimit} Over Limit (≥100%)
            </span>
            <span aria-hidden="true">·</span>
            <span className={counts.approaching > 0 ? 'text-amber-300 font-semibold' : 'text-slate-300'}>
              {counts.approaching} Approaching (70–99%)
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300">{counts.normal} Normal (&lt;70%)</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Metric Mode Toggle */}
          <div
            role="group"
            aria-label="Heat map traffic metric"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#0A101F] border border-[#1E293B]"
          >
            {(
              [
                { id: 'total', label: 'Total Mbps' },
                { id: 'down', label: 'Download' },
                { id: 'up', label: 'Upload' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetricMode(opt.id)}
                className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  metricMode === opt.id
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Hot Filter Toggle */}
          <div
            role="group"
            aria-label="Port threshold filter"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#0A101F] border border-[#1E293B]"
          >
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filterMode === 'all' ? 'bg-slate-700 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              All Ports ({enrichedPorts.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('hot')}
              className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filterMode === 'hot'
                  ? 'bg-amber-600 text-white'
                  : 'text-amber-300 hover:text-white'
              }`}
            >
              Hot ≥70% ({counts.hotTotal})
            </button>
          </div>

          {/* Sort Mode Toggle */}
          <button
            type="button"
            onClick={() => setSortMode((s) => (s === 'port' ? 'hottest' : 'port'))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-[#1E293B] text-slate-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Thermometer className="w-3.5 h-3.5 text-amber-300" />
            <span>{sortMode === 'hottest' ? 'Sorted: Hottest First' : 'Sort: By Port'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenThresholdSettings}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#162038] hover:bg-[#1E2B4A] border border-slate-700 text-cyan-200 font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Edit Limits</span>
          </button>
        </div>
      </div>

      {/* Continuous Thermal Color Scale Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-[#0A101F] border border-[#1E293B] px-3.5 py-2.5 text-[11px]">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-slate-300 font-medium whitespace-nowrap shrink-0">
            Threshold Saturation Scale
          </span>
          <div className="flex-1 max-w-md flex flex-col gap-1">
            <div
              className="h-2.5 w-full rounded-sm"
              style={{
                background:
                  'linear-gradient(90deg, rgb(16,185,129) 0%, rgb(52,211,153) 45%, rgb(234,179,8) 65%, rgb(245,158,11) 80%, rgb(249,115,22) 92%, rgb(225,29,72) 100%)',
              }}
            />
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
              <span>0% Cool</span>
              <span>50% Moderate</span>
              <span className="text-amber-300">70% Approaching</span>
              <span className="text-orange-300">85% Critical</span>
              <span className="text-rose-300">≥100% Over</span>
            </div>
          </div>
        </div>
        <div className="text-slate-300 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0">
          Updated {latestSample?.time || new Date().toTimeString().slice(0, 8)}
        </div>
      </div>

      {/* Live PON Port Thermal Tiles */}
      {displayedPorts.length === 0 ? (
        <div className="rounded-lg bg-[#0A101F] border border-[#1E293B] p-6 text-center space-y-3">
          <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
          <div className="text-sm font-medium text-white">
            No PON ports are currently approaching or exceeding 70% of their Mbps threshold.
          </div>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
          >
            Show All PON Ports
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {displayedPorts.map((item) => {
            const { port, tier } = item;
            const isUp = port.status === 'Up';
            const fillWidthPct = isUp ? Math.max(2, Math.min(100, item.thresholdPct)) : 0;
            return (
              <div
                key={port.id}
                style={{
                  background: tier.tileGradient,
                  borderColor: tier.borderColor,
                }}
                className="rounded-xl border p-4 flex flex-col justify-between gap-3 transition-transform duration-150 hover:-translate-y-0.5"
              >
                {/* Port Header + Explicit Thermal Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-base text-white truncate">
                        {port.label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {port.slotPort}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5">
                      {item.onlineCount}/{item.totalOnuCount} ONUs · Limit {item.thresholdMaxMbps} Mbps
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className={`inline-flex items-center gap-1 text-xs font-semibold ${tier.textClass}`}>
                      {isUp && item.thresholdPct >= 70 ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ) : isUp ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : null}
                      <span>{tier.label}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-300 tabular-nums mt-0.5">
                      {port.status}
                    </div>
                  </div>
                </div>

                {/* Primary Live Throughput & % of Threshold */}
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 tabular-nums">
                    <div className="font-mono text-xl font-bold text-white">
                      {item.selectedMbps.toFixed(1)}{' '}
                      <span className="text-xs font-normal text-slate-300">Mbps</span>
                    </div>
                    <div className={`font-mono text-sm font-bold ${tier.textClass}`}>
                      {isUp ? `${item.thresholdPct.toFixed(1)}%` : '--'}
                    </div>
                  </div>

                  {/* Gradient Saturation Bar with 70% / 85% markers */}
                  <div className="relative h-2.5 w-full rounded-sm bg-[#060A14] overflow-hidden border border-white/10">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${fillWidthPct}%`,
                        background: tier.barGradient,
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-px bg-amber-300/70"
                      style={{ left: '70%' }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-px bg-orange-300/80"
                      style={{ left: '85%' }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300">
                    <span>
                      {!isUp
                        ? 'Link offline'
                        : item.headroomMbps >= 0
                        ? `Headroom ${item.headroomMbps}M`
                        : `Over by +${Math.abs(item.headroomMbps)}M`}
                    </span>
                    {isUp && Math.abs(item.deltaMbps) >= 0.5 ? (
                      <span
                        className={`inline-flex items-center gap-0.5 ${
                          item.deltaMbps > 0 ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        {item.deltaMbps > 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : (
                          <TrendingDown className="w-3 h-3" />
                        )}
                        {item.deltaMbps > 0 ? '+' : ''}
                        {item.deltaMbps}M
                      </span>
                    ) : (
                      <span className="text-slate-400">Steady</span>
                    )}
                  </div>
                </div>

                {/* Directional Traffic & Actions */}
                <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2.5 font-mono tabular-nums text-slate-200">
                    <span className="inline-flex items-center gap-0.5 text-violet-300">
                      <ArrowDown className="w-3 h-3" />
                      {item.liveDown}M
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-emerald-300">
                      <ArrowUp className="w-3 h-3" />
                      {item.liveUp}M
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectPort(port.id)}
                      className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-medium whitespace-nowrap cursor-pointer"
                    >
                      SFP
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToOnuPon(port.id)}
                      className="px-2.5 py-1 rounded bg-cyan-600/80 hover:bg-cyan-500 text-white font-medium whitespace-nowrap cursor-pointer"
                    >
                      ONUs
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Real-Time Temporal Thermal Matrix (PON Ports × Rolling Time Samples) */}
      <div className="rounded-xl bg-[#0A101F] border border-[#1E293B] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-semibold text-white">
              Temporal Threshold Intensity Matrix ({recentSamples.length} Live Time Slices)
            </h3>
            <p className="text-[11px] text-slate-400">
              Hover or focus any cell to inspect exact port load vs. configured Mbps cap over time
            </p>
          </div>

          <div className="text-[11px] font-mono tabular-nums text-slate-200">
            {hoveredCell ? (
              <span>
                <strong className="text-white">{hoveredCell.portLabel}</strong>
                {' · '}
                {hoveredCell.time}
                {' · '}
                {hoveredCell.isPortUp
                  ? `${hoveredCell.mbps.toFixed(1)} / ${hoveredCell.thresholdMaxMbps} Mbps (${hoveredCell.pct.toFixed(
                      1
                    )}%) · ↓${hoveredCell.downMbps.toFixed(1)}M ↑${hoveredCell.upMbps.toFixed(1)}M`
                  : 'Port Down'}
              </span>
            ) : (
              <span className="text-slate-400">Hover a time cell for exact Mbps readout</span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[540px] space-y-1.5">
            {displayedPorts.map((row) => {
              const isUp = row.port.status === 'Up';
              return (
                <div key={row.port.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectPort(row.port.id)}
                    className="w-24 shrink-0 text-left font-mono text-[11px] font-semibold text-slate-200 hover:text-cyan-300 truncate cursor-pointer"
                  >
                    {row.port.label}
                  </button>
                  <div
                    className="flex-1 grid gap-1"
                    style={{
                      gridTemplateColumns: `repeat(${recentSamples.length}, minmax(16px, 1fr))`,
                    }}
                  >
                    {recentSamples.map((sample, colIdx) => {
                      const pt = sample.perPon[row.port.id] || {
                        downMbps: row.liveDown,
                        upMbps: row.liveUp,
                        totalMbps: row.liveTotal,
                      };
                      const val = isUp
                        ? metricMode === 'down'
                          ? pt.downMbps
                          : metricMode === 'up'
                          ? pt.upMbps
                          : pt.totalMbps
                        : 0;
                      const pct = isUp
                        ? Number(((val / Math.max(1, row.thresholdMaxMbps)) * 100).toFixed(1))
                        : 0;
                      const cellTier = getHeatTier(pct, isUp);
                      const isSelected =
                        hoveredCell?.ponId === row.port.id && hoveredCell?.time === sample.time;

                      return (
                        <button
                          key={`${row.port.id}-${sample.time}-${colIdx}`}
                          type="button"
                          onMouseEnter={() =>
                            setHoveredCell({
                              ponId: row.port.id,
                              portLabel: row.port.label,
                              time: sample.time,
                              mbps: val,
                              downMbps: pt.downMbps,
                              upMbps: pt.upMbps,
                              thresholdMaxMbps: row.thresholdMaxMbps,
                              pct,
                              isPortUp: isUp,
                            })
                          }
                          onFocus={() =>
                            setHoveredCell({
                              ponId: row.port.id,
                              portLabel: row.port.label,
                              time: sample.time,
                              mbps: val,
                              downMbps: pt.downMbps,
                              upMbps: pt.upMbps,
                              thresholdMaxMbps: row.thresholdMaxMbps,
                              pct,
                              isPortUp: isUp,
                            })
                          }
                          onClick={() => onSelectPort(row.port.id)}
                          aria-label={`${row.port.label} at ${sample.time}: ${val.toFixed(
                            1
                          )} Mbps (${pct.toFixed(1)}% of ${row.thresholdMaxMbps} Mbps limit)`}
                          style={{
                            backgroundColor: cellTier.cellBackground,
                            outline: isSelected ? '2px solid #38BDF8' : 'none',
                          }}
                          className="h-7 rounded-sm flex items-center justify-center font-mono text-[9.5px] font-semibold text-white/95 tabular-nums transition-transform duration-100 hover:scale-105 cursor-pointer"
                        >
                          {recentSamples.length <= 16 ? (isUp ? `${Math.round(pct)}%` : '--') : ''}
                        </button>
                      );
                    })}
                  </div>
                  <div className="w-20 shrink-0 text-right font-mono text-[11px] tabular-nums">
                    <span className={row.tier.textClass}>
                      {isUp ? `${row.thresholdPct.toFixed(0)}%` : 'Down'}
                    </span>
                  </div>
                </div>
              );
            })}

            {/* Time axis footer */}
            <div className="flex items-center gap-2 pt-1 text-[10px] font-mono text-slate-400 tabular-nums">
              <span className="w-24 shrink-0">Timeline</span>
              <div className="flex-1 flex items-center justify-between">
                <span>{recentSamples[0]?.time || '--'}</span>
                {recentSamples.length > 2 && (
                  <span>{recentSamples[Math.floor(recentSamples.length / 2)]?.time}</span>
                )}
                <span>{recentSamples[recentSamples.length - 1]?.time || '--'}</span>
              </div>
              <span className="w-20 shrink-0 text-right">Limit %</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
