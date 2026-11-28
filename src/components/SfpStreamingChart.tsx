import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Pause, Play, RefreshCw, Zap } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OltPort, PonBandwidthSample } from '../types/olt';

export interface SfpStreamingChartProps {
  ponTrafficHistory: PonBandwidthSample[];
  fiberSfpPorts: OltPort[];
  selectedPortId?: string;
  onSelectPortId?: (portId: string) => void;
  livePolling?: boolean;
  onToggleLivePolling?: () => void;
}

type OpticalMetricMode = 'rx' | 'tx';
type WindowMinutes = 15 | 10 | 5;

const REFRESH_INTERVAL_MS = 3500;

const PORT_PALETTE = [
  '#06B6D4', // Cyan
  '#10B981', // Emerald
  '#A855F7', // Violet
  '#38BDF8', // Sky
  '#EC4899', // Rose-Pink
  '#22C55E', // Green
  '#818CF8', // Indigo
  '#2DD4BF', // Teal
];

const TEMP_PALETTE = [
  '#F59E0B', // Amber
  '#FB923C', // Orange
  '#FACC15', // Yellow
  '#F87171', // Coral
  '#FBBF24', // Gold
  '#FB7185', // Rose
  '#FDE047', // Lemon
  '#FDBA74', // Peach
];

export const SfpStreamingChart: React.FC<SfpStreamingChartProps> = ({
  ponTrafficHistory,
  fiberSfpPorts,
  selectedPortId = 'ALL',
  onSelectPortId,
  livePolling = true,
  onToggleLivePolling,
}) => {
  const [windowMinutes, setWindowMinutes] = useState<WindowMinutes>(15);
  const [opticalMetric, setOpticalMetric] = useState<OpticalMetricMode>('rx');
  const [showOpticalLines, setShowOpticalLines] = useState<boolean>(true);
  const [showTempLines, setShowTempLines] = useState<boolean>(true);
  const [localPaused, setLocalPaused] = useState<boolean>(false);
  const [extraTicks, setExtraTicks] = useState<PonBandwidthSample[]>([]);
  const [lastSyncClock, setLastSyncClock] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
      d.getSeconds()
    ).padStart(2, '0')}`;
  });

  const lastHistorySigRef = useRef<string>('');
  const lastHistoryUpdateAtRef = useRef<number>(Date.now());

  const isStreamingActive = livePolling && !localPaused;

  // Sync directly whenever external ponTrafficHistory updates from App.tsx (every 3.5s)
  useEffect(() => {
    const latest = ponTrafficHistory[ponTrafficHistory.length - 1];
    const sig = latest ? `${ponTrafficHistory.length}-${latest.time}-${latest.timestampMs ?? 0}` : '0';
    if (sig !== lastHistorySigRef.current) {
      lastHistorySigRef.current = sig;
      lastHistoryUpdateAtRef.current = Date.now();
      if (latest?.time) {
        setLastSyncClock(latest.time);
      }
      setExtraTicks([]);
    }
  }, [ponTrafficHistory]);

  // Guaranteed 3.5-second streaming refresh heartbeat aligned to the telemetry polling interval
  useEffect(() => {
    if (!isStreamingActive) return;

    const timer = setInterval(() => {
      const now = new Date();
      const tsMs = now.getTime();
      const clock = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      setLastSyncClock(clock);

      if (tsMs - lastHistoryUpdateAtRef.current >= REFRESH_INTERVAL_MS - 150) {
        const perPon: PonBandwidthSample['perPon'] = {};
        const perSfp: NonNullable<PonBandwidthSample['perSfp']> = {};
        for (const p of fiberSfpPorts) {
          if (p.group === 'PON') {
            perPon[p.id] = {
              downMbps: p.status === 'Up' ? Number(p.txMbps.toFixed(1)) : 0,
              upMbps: p.status === 'Up' ? Number(p.rxMbps.toFixed(1)) : 0,
              totalMbps: p.status === 'Up' ? Number((p.txMbps + p.rxMbps).toFixed(1)) : 0,
            };
          }
          perSfp[p.id] = {
            txPowerDbm: p.txPowerDbm,
            rxPowerDbm: p.rxPowerDbm,
            temperatureC: p.temperatureC,
          };
        }
        setExtraTicks((prev) => [
          ...prev.slice(-40),
          { time: clock, timestampMs: tsMs, perPon, perSfp },
        ]);
      }
    }, REFRESH_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [isStreamingActive, fiberSfpPorts]);

  const combinedHistory = useMemo(() => {
    if (extraTicks.length === 0) return ponTrafficHistory;
    return [...ponTrafficHistory, ...extraTicks].slice(-560);
  }, [ponTrafficHistory, extraTicks]);

  const plottedPorts = useMemo(() => {
    if (selectedPortId !== 'ALL') {
      const match = fiberSfpPorts.find((p) => p.id === selectedPortId);
      if (match) return [match];
    }
    const upPorts = fiberSfpPorts.filter((p) => p.status === 'Up');
    return (upPorts.length > 0 ? upPorts : fiberSfpPorts).slice(0, 6);
  }, [fiberSfpPorts, selectedPortId]);

  const chartData = useMemo(() => {
    const latestTs =
      combinedHistory[combinedHistory.length - 1]?.timestampMs ?? Date.now();
    const cutoffMs = latestTs - windowMinutes * 60 * 1000;
    const windowed = combinedHistory.filter(
      (s) => (s.timestampMs ?? latestTs) >= cutoffMs
    );
    const source = windowed.length > 0 ? windowed : combinedHistory;

    return source.map((sample) => {
      const row: Record<string, string | number | null> = {
        time: sample.time,
      };
      for (const port of plottedPorts) {
        const snap = sample.perSfp?.[port.id];
        const rx = snap?.rxPowerDbm ?? port.rxPowerDbm;
        const tx = snap?.txPowerDbm ?? port.txPowerDbm;
        const temp = snap?.temperatureC ?? port.temperatureC;

        row[`${port.id}_rx`] = rx !== null && Number.isFinite(rx) ? Number(rx.toFixed(2)) : null;
        row[`${port.id}_tx`] = tx !== null && Number.isFinite(tx) ? Number(tx.toFixed(2)) : null;
        row[`${port.id}_temp`] =
          temp !== null && Number.isFinite(temp) ? Number(temp.toFixed(1)) : null;
      }
      return row;
    });
  }, [combinedHistory, plottedPorts, windowMinutes]);

  const fluctuationStats = useMemo(() => {
    const rxVals: number[] = [];
    const txVals: number[] = [];
    const tempVals: number[] = [];

    for (const row of chartData) {
      for (const port of plottedPorts) {
        const rx = row[`${port.id}_rx`];
        const tx = row[`${port.id}_tx`];
        const temp = row[`${port.id}_temp`];
        if (typeof rx === 'number' && Number.isFinite(rx)) rxVals.push(rx);
        if (typeof tx === 'number' && Number.isFinite(tx)) txVals.push(tx);
        if (typeof temp === 'number' && Number.isFinite(temp)) tempVals.push(temp);
      }
    }

    const range = (arr: number[], decimals: number) => {
      if (arr.length === 0) return null;
      const min = Math.min(...arr);
      const max = Math.max(...arr);
      return {
        min: Number(min.toFixed(decimals)),
        max: Number(max.toFixed(decimals)),
        delta: Number((max - min).toFixed(decimals)),
      };
    };

    return {
      rx: range(rxVals, 2),
      tx: range(txVals, 2),
      temp: range(tempVals, 1),
    };
  }, [chartData, plottedPorts]);

  const latestRow = chartData[chartData.length - 1] || null;
  const isSinglePortMode = selectedPortId !== 'ALL' && plottedPorts.length === 1;

  const toggleMetricGroup = (group: 'optical' | 'temp') => {
    if (group === 'optical') {
      if (showOpticalLines && !showTempLines) return;
      setShowOpticalLines((v) => !v);
    } else {
      if (showTempLines && !showOpticalLines) return;
      setShowTempLines((v) => !v);
    }
  };

  return (
    <section
      aria-label="15-Minute Optical Power and Temperature Streaming Chart"
      className="rounded-xl bg-[#140E38] border border-[#2C2366] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight">
              15-Minute Optical Power (dBm) &amp; Temperature (°C) Live Stream
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-cyan-300">
              <RefreshCw
                className={`w-3 h-3 ${isStreamingActive ? 'animate-spin' : ''}`}
                style={{ animationDuration: '3.5s' }}
              />
              <span>
                {isStreamingActive ? '3.5s Synced Stream' : 'Stream Paused'}
              </span>
            </span>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#9E97C8] flex flex-wrap items-center gap-2">
            <span className="text-white font-semibold">
              {isSinglePortMode ? plottedPorts[0].id : `${plottedPorts.length} Active Fiber SFPs`}
            </span>
            <span aria-hidden="true">·</span>
            <span>Window: Last {windowMinutes}m</span>
            <span aria-hidden="true">·</span>
            <span>ponTrafficHistory ({chartData.length} pts)</span>
            <span aria-hidden="true">·</span>
            <span>Updated {lastSyncClock}</span>
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Sub-window selector within the 15-minute buffer */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            {([15, 10, 5] as WindowMinutes[]).map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setWindowMinutes(mins)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  windowMinutes === mins
                    ? 'bg-cyan-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                {mins}m
              </button>
            ))}
          </div>

          {!isSinglePortMode && (
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
              <button
                type="button"
                onClick={() => setOpticalMetric('rx')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  opticalMetric === 'rx'
                    ? 'bg-[#251E5D] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                OLT Rx (dBm)
              </button>
              <button
                type="button"
                onClick={() => setOpticalMetric('tx')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  opticalMetric === 'tx'
                    ? 'bg-[#251E5D] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                SFP Tx (dBm)
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => toggleMetricGroup('optical')}
              aria-pressed={showOpticalLines}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showOpticalLines
                  ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-400/40'
                  : 'text-[#8B83B8] hover:text-white border border-transparent'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Optical dBm</span>
            </button>
            <button
              type="button"
              onClick={() => toggleMetricGroup('temp')}
              aria-pressed={showTempLines}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showTempLines
                  ? 'bg-amber-600/30 text-amber-200 border border-amber-400/40'
                  : 'text-[#8B83B8] hover:text-white border border-transparent'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Temp °C</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!livePolling && onToggleLivePolling) {
                onToggleLivePolling();
                setLocalPaused(false);
              } else {
                setLocalPaused((p) => !p);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              isStreamingActive
                ? 'bg-emerald-600/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-600/30'
                : 'bg-amber-600/20 border-amber-400/45 text-amber-200 hover:bg-amber-600/30'
            }`}
          >
            {isStreamingActive ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause 3.5s</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume 3.5s</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 15-Minute Optical & Thermal Fluctuation Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-[#09061A] border border-[#241C55] p-3 font-mono tabular-nums text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#9E97C8]">SFP Tx Range ({windowMinutes}m):</span>
          <span className="text-emerald-300 font-semibold">
            {fluctuationStats.tx
              ? `${fluctuationStats.tx.min > 0 ? '+' : ''}${fluctuationStats.tx.min} .. ${
                  fluctuationStats.tx.max > 0 ? '+' : ''
                }${fluctuationStats.tx.max} dBm (Δ ${fluctuationStats.tx.delta})`
              : '--'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#9E97C8]">OLT Rx Range ({windowMinutes}m):</span>
          <span className="text-cyan-300 font-semibold">
            {fluctuationStats.rx
              ? `${fluctuationStats.rx.min} .. ${fluctuationStats.rx.max} dBm (Δ ${fluctuationStats.rx.delta})`
              : '--'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#9E97C8]">Temp Range ({windowMinutes}m):</span>
          <span className="text-amber-300 font-semibold">
            {fluctuationStats.temp
              ? `${fluctuationStats.temp.min} .. ${fluctuationStats.temp.max} °C (Δ ${fluctuationStats.temp.delta}°)`
              : '--'}
          </span>
        </div>
      </div>

      {/* Interactive Port Filter + Live Readout Legend */}
      <div className="flex flex-wrap items-center gap-2">
        {onSelectPortId && (
          <button
            type="button"
            onClick={() => onSelectPortId('ALL')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              selectedPortId === 'ALL'
                ? 'bg-[#251E5D] border-cyan-400/60 text-white'
                : 'bg-[#0D0926] border-[#251E58] text-[#9E97C8] hover:text-white'
            }`}
          >
            All Fiber SFPs
          </button>
        )}
        {plottedPorts.map((port, idx) => {
          const pColor = PORT_PALETTE[idx % PORT_PALETTE.length];
          const tColor = TEMP_PALETTE[idx % TEMP_PALETTE.length];
          const rxVal = latestRow?.[`${port.id}_rx`];
          const txVal = latestRow?.[`${port.id}_tx`];
          const tempVal = latestRow?.[`${port.id}_temp`];
          const shownDbm = opticalMetric === 'rx' ? rxVal : txVal;
          return (
            <button
              key={port.id}
              type="button"
              onClick={() => onSelectPortId?.(port.id)}
              className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                selectedPortId === port.id
                  ? 'bg-[#251E5D] border-cyan-400/70 text-white'
                  : 'bg-[#09061A] border-[#241C55] text-[#C4BEE8] hover:border-[#3E3394]'
              }`}
            >
              <span style={{ color: pColor }} className="font-semibold">
                ● {port.id}
              </span>
              {showOpticalLines && (
                <span>
                  {typeof shownDbm === 'number'
                    ? `${shownDbm > 0 ? '+' : ''}${shownDbm.toFixed(2)} dBm`
                    : '--'}
                </span>
              )}
              {showTempLines && (
                <span style={{ color: tColor }}>
                  {typeof tempVal === 'number' ? `${tempVal.toFixed(1)}°C` : '--'}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Multi-Line Recharts Streaming Viewport */}
      <div className="h-[290px] w-full rounded-lg bg-[#09061A] border border-[#241C55] p-3">
        {chartData.length > 0 && plottedPorts.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
              <XAxis
                dataKey="time"
                minTickGap={26}
                tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                stroke="#2B2264"
              />
              {showOpticalLines && (
                <YAxis
                  yAxisId="power"
                  domain={[-35, 10]}
                  tick={{ fill: '#67E8F9', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" dBm"
                  width={62}
                />
              )}
              {showTempLines && (
                <YAxis
                  yAxisId="temp"
                  orientation="right"
                  domain={[20, 75]}
                  tick={{ fill: '#FCD34D', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" °C"
                  width={54}
                />
              )}
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0D0926',
                  borderColor: '#3B3085',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontFamily: 'monospace',
                }}
              />
              {showOpticalLines && (
                <ReferenceLine
                  yAxisId="power"
                  y={-27}
                  stroke="#F43F5E"
                  strokeDasharray="4 4"
                  label={{ value: 'LOS -27 dBm', fill: '#FDA4AF', fontSize: 10 }}
                />
              )}
              {showTempLines && (
                <ReferenceLine
                  yAxisId="temp"
                  y={65}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  label={{ value: '65°C Limit', fill: '#FDE68A', fontSize: 10 }}
                />
              )}

              {showOpticalLines && isSinglePortMode && (
                <>
                  <Line
                    yAxisId="power"
                    type="monotone"
                    dataKey={`${plottedPorts[0].id}_tx`}
                    name={`${plottedPorts[0].id} Tx (dBm)`}
                    stroke="#10B981"
                    strokeWidth={2.2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="power"
                    type="monotone"
                    dataKey={`${plottedPorts[0].id}_rx`}
                    name={`${plottedPorts[0].id} OLT Rx (dBm)`}
                    stroke="#06B6D4"
                    strokeWidth={2.2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                </>
              )}

              {showOpticalLines &&
                !isSinglePortMode &&
                plottedPorts.map((port, idx) => (
                  <Line
                    key={`${port.id}-opt`}
                    yAxisId="power"
                    type="monotone"
                    dataKey={`${port.id}_${opticalMetric}`}
                    name={`${port.id} ${opticalMetric === 'rx' ? 'Rx' : 'Tx'} (dBm)`}
                    stroke={PORT_PALETTE[idx % PORT_PALETTE.length]}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}

              {showTempLines &&
                plottedPorts.map((port, idx) => (
                  <Line
                    key={`${port.id}-temp`}
                    yAxisId="temp"
                    type="monotone"
                    dataKey={`${port.id}_temp`}
                    name={`${port.id} Temp (°C)`}
                    stroke={TEMP_PALETTE[idx % TEMP_PALETTE.length]}
                    strokeWidth={1.8}
                    strokeDasharray="5 3"
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-[#8B83B8]">
            ponTrafficHistory থেকে লাইভ SFP ডেটা লোড হচ্ছে...
          </div>
        )}
      </div>
    </section>
  );
};
