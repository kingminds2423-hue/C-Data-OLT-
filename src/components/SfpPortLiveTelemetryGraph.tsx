import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Flame,
  Gauge,
  LayoutGrid,
  RotateCcw,
  Thermometer,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OltPort, PonBandwidthSample } from '../types/olt';

export interface SfpPortStreamSummary {
  port: OltPort;
  downloadMbps: number;
  uploadMbps: number;
  totalMbps: number;
  ratedMbps: number;
  utilizationPct: number;
  activeCount: number;
  losCount: number;
}

export interface SfpPortMetricPoint {
  time: string;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  temperatureC: number | null;
  totalMbps: number;
  downloadMbps: number;
  uploadMbps: number;
}

interface SfpPortLiveTelemetryGraphProps {
  sfpSummaries: SfpPortStreamSummary[];
  ponHistory: PonBandwidthSample[];
  selectedPortId: string;
  onSelectPortId: (portId: string) => void;
  isStreaming: boolean;
  isDemoMode?: boolean;
}

type ViewLayoutMode = 'focused' | 'matrix';

function formatClockTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`;
}

function buildInitialBufferForPort(
  summary: SfpPortStreamSummary,
  ponHistory: PonBandwidthSample[],
  maxPoints: number,
  isDemoMode: boolean
): SfpPortMetricPoint[] {
  const { port, downloadMbps, uploadMbps } = summary;
  const isUp = port.status === 'Up';
  const baseTx = port.txPowerDbm;
  const baseRx = port.rxPowerDbm;
  const baseTemp = port.temperatureC;

  const historySlice = ponHistory.slice(-Math.min(maxPoints, 24));
  const points: SfpPortMetricPoint[] = historySlice.map((sample, idx) => {
    const ponSample = sample.perPon[port.id];
    const sfpSample = sample.perSfp?.[port.id];
    const down = isUp
      ? Number((ponSample?.downMbps ?? sfpSample?.downMbps ?? downloadMbps).toFixed(1))
      : 0;
    const up = isUp
      ? Number((ponSample?.upMbps ?? sfpSample?.upMbps ?? uploadMbps).toFixed(1))
      : 0;
    const wave = isDemoMode ? Math.sin(idx * 0.65) : 0;

    const rawTx = sfpSample?.txPowerDbm ?? baseTx;
    const rawRx = sfpSample?.rxPowerDbm ?? baseRx;
    const rawTemp = sfpSample?.temperatureC ?? baseTemp;

    return {
      time: sample.time,
      txPowerDbm:
        rawTx !== null && Number.isFinite(rawTx)
          ? Number((rawTx + (isUp ? wave * 0.04 : 0)).toFixed(2))
          : null,
      rxPowerDbm:
        rawRx !== null && Number.isFinite(rawRx)
          ? Number((rawRx + (isUp ? wave * 0.08 : 0)).toFixed(2))
          : null,
      temperatureC:
        rawTemp !== null && Number.isFinite(rawTemp)
          ? Number((rawTemp + wave * (isUp ? 0.35 : 0.1)).toFixed(1))
          : null,
      totalMbps: Number((down + up).toFixed(1)),
      downloadMbps: down,
      uploadMbps: up,
    };
  });

  if (points.length === 0) {
    points.push({
      time: formatClockTime(new Date()),
      txPowerDbm: baseTx !== null && Number.isFinite(baseTx) ? Number(baseTx.toFixed(2)) : null,
      rxPowerDbm: baseRx !== null && Number.isFinite(baseRx) ? Number(baseRx.toFixed(2)) : null,
      temperatureC: baseTemp !== null && Number.isFinite(baseTemp) ? Number(baseTemp.toFixed(1)) : null,
      totalMbps: Number((downloadMbps + uploadMbps).toFixed(1)),
      downloadMbps: Number(downloadMbps.toFixed(1)),
      uploadMbps: Number(uploadMbps.toFixed(1)),
    });
  }

  return points;
}

export const SfpPortLiveTelemetryGraph: React.FC<SfpPortLiveTelemetryGraphProps> = ({
  sfpSummaries,
  ponHistory,
  selectedPortId,
  onSelectPortId,
  isStreaming,
  isDemoMode = false,
}) => {
  const [layoutMode, setLayoutMode] = useState<ViewLayoutMode>('focused');
  const [focusedPortId, setFocusedPortId] = useState<string>(() => {
    if (selectedPortId !== 'ALL') return selectedPortId;
    const firstUp = sfpSummaries.find((s) => s.port.status === 'Up');
    return firstUp?.port.id || sfpSummaries[0]?.port.id || '';
  });
  const [showBandwidth, setShowBandwidth] = useState<boolean>(true);
  const [showOpticalPower, setShowOpticalPower] = useState<boolean>(true);
  const [showTemperature, setShowTemperature] = useState<boolean>(true);
  const [windowPoints, setWindowPoints] = useState<30 | 60>(30);
  const [portStreams, setPortStreams] = useState<Record<string, SfpPortMetricPoint[]>>({});

  // Sync focused SFP port when user picks a specific SFP in parent dashboard
  useEffect(() => {
    if (selectedPortId !== 'ALL' && sfpSummaries.some((s) => s.port.id === selectedPortId)) {
      setFocusedPortId(selectedPortId);
    } else if (!sfpSummaries.some((s) => s.port.id === focusedPortId)) {
      const firstUp = sfpSummaries.find((s) => s.port.status === 'Up');
      setFocusedPortId(firstUp?.port.id || sfpSummaries[0]?.port.id || '');
    }
  }, [selectedPortId, sfpSummaries, focusedPortId]);

  // Seed stream buffers for any newly appearing SFP ports
  useEffect(() => {
    setPortStreams((prev) => {
      let changed = false;
      const next: Record<string, SfpPortMetricPoint[]> = { ...prev };
      for (const summary of sfpSummaries) {
        if (!next[summary.port.id] || next[summary.port.id].length === 0) {
          next[summary.port.id] = buildInitialBufferForPort(
            summary,
            ponHistory,
            windowPoints,
            isDemoMode
          );
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sfpSummaries, ponHistory, windowPoints, isDemoMode]);

  // Live 1.5s multi-metric streaming tick across ALL SFP ports independently
  useEffect(() => {
    if (!isStreaming || sfpSummaries.length === 0) return;

    const timer = setInterval(() => {
      const nowLabel = formatClockTime(new Date());
      setPortStreams((prev) => {
        const next: Record<string, SfpPortMetricPoint[]> = {};
        for (const summary of sfpSummaries) {
          const { port, downloadMbps, uploadMbps } = summary;
          const existing =
            prev[port.id] && prev[port.id].length > 0
              ? prev[port.id]
              : buildInitialBufferForPort(summary, ponHistory, windowPoints, isDemoMode);
          const last = existing[existing.length - 1];
          const isUp = port.status === 'Up';

          const txBase = port.txPowerDbm;
          const rxBase = port.rxPowerDbm;
          const tempBase = port.temperatureC;

          const nextDown = !isUp
            ? 0
            : isDemoMode
            ? Number(
                Math.max(
                  0,
                  downloadMbps + (Math.random() - 0.48) * Math.max(1.8, downloadMbps * 0.045)
                ).toFixed(1)
              )
            : Number(downloadMbps.toFixed(1));
          const nextUp = !isUp
            ? 0
            : isDemoMode
            ? Number(
                Math.max(
                  0,
                  uploadMbps + (Math.random() - 0.48) * Math.max(0.7, uploadMbps * 0.05)
                ).toFixed(1)
              )
            : Number(uploadMbps.toFixed(1));

          const prevTemp = last?.temperatureC ?? tempBase;
          const nextTemp =
            tempBase !== null && Number.isFinite(tempBase)
              ? isDemoMode && prevTemp !== null
                ? Number(
                    Math.max(
                      15,
                      Math.min(85, prevTemp + (tempBase - prevTemp) * 0.25 + (Math.random() - 0.5) * 0.35)
                    ).toFixed(1)
                  )
                : Number(tempBase.toFixed(1))
              : null;

          const nextTx =
            txBase !== null && Number.isFinite(txBase)
              ? Number((txBase + (isDemoMode && isUp ? (Math.random() - 0.5) * 0.08 : 0)).toFixed(2))
              : null;
          const nextRx =
            rxBase !== null && Number.isFinite(rxBase)
              ? Number((rxBase + (isDemoMode && isUp ? (Math.random() - 0.5) * 0.14 : 0)).toFixed(2))
              : null;

          const sample: SfpPortMetricPoint = {
            time: nowLabel,
            txPowerDbm: nextTx,
            rxPowerDbm: nextRx,
            temperatureC: nextTemp,
            totalMbps: Number((nextDown + nextUp).toFixed(1)),
            downloadMbps: nextDown,
            uploadMbps: nextUp,
          };

          next[port.id] = [...existing.slice(-(windowPoints - 1)), sample];
        }
        return next;
      });
    }, 1500);

    return () => clearInterval(timer);
  }, [isStreaming, sfpSummaries, ponHistory, windowPoints, isDemoMode]);

  const handleResetBuffers = () => {
    const fresh: Record<string, SfpPortMetricPoint[]> = {};
    for (const summary of sfpSummaries) {
      fresh[summary.port.id] = buildInitialBufferForPort(
        summary,
        ponHistory,
        windowPoints,
        isDemoMode
      );
    }
    setPortStreams(fresh);
  };

  const toggleChannel = (channel: 'bw' | 'power' | 'temp') => {
    const activeCount = [showBandwidth, showOpticalPower, showTemperature].filter(Boolean).length;
    if (channel === 'bw') {
      if (showBandwidth && activeCount === 1) return;
      setShowBandwidth((v) => !v);
    } else if (channel === 'power') {
      if (showOpticalPower && activeCount === 1) return;
      setShowOpticalPower((v) => !v);
    } else {
      if (showTemperature && activeCount === 1) return;
      setShowTemperature((v) => !v);
    }
  };

  const activeSummary = useMemo(
    () => sfpSummaries.find((s) => s.port.id === focusedPortId) || sfpSummaries[0] || null,
    [sfpSummaries, focusedPortId]
  );

  const activeBuffer = useMemo(() => {
    if (!activeSummary) return [];
    return portStreams[activeSummary.port.id] || [];
  }, [activeSummary, portStreams]);

  const latestPoint = activeBuffer[activeBuffer.length - 1] || null;

  const getThermalLabel = (tempC: number | null) => {
    if (tempC === null) return { label: 'N/A', tone: 'text-[#9E97C8]' };
    if (tempC >= 65) return { label: 'Critical', tone: 'text-rose-300' };
    if (tempC >= 55) return { label: 'Elevated', tone: 'text-amber-300' };
    return { label: 'Nominal', tone: 'text-emerald-300' };
  };

  const getOpticalRxLabel = (rxDbm: number | null, status: string) => {
    if (status !== 'Up') return { label: 'Link Down', tone: 'text-rose-300' };
    if (rxDbm === null) return { label: 'N/A', tone: 'text-[#9E97C8]' };
    if (rxDbm < -27) return { label: 'LOS Alert', tone: 'text-rose-300' };
    if (rxDbm < -24) return { label: 'Marginal', tone: 'text-amber-300' };
    return { label: 'Optimal', tone: 'text-emerald-300' };
  };

  if (sfpSummaries.length === 0) {
    return (
      <section className="rounded-xl bg-[#140E38] border border-[#2C2366] p-6 text-center text-xs text-[#9E97C8]">
        কোনো ফাইবার SFP পোর্ট পাওয়া যায়নি।
      </section>
    );
  }

  return (
    <section
      aria-label="Per-SFP Port Optical Power, Temperature, and Bandwidth Live Stream"
      className="rounded-xl bg-[#140E38] border border-[#2C2366] p-4 sm:p-5 space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight">
              Per-SFP Optical Power, Temperature &amp; Bandwidth Stream
            </h2>
            <span className="text-xs font-mono tabular-nums text-cyan-300">
              {isStreaming ? '● Live 1.5s Sampling' : '○ Sampling Paused'}
            </span>
          </div>
          {activeSummary && (
            <div className="text-xs font-mono tabular-nums text-[#9E97C8] flex flex-wrap items-center gap-2">
              <span className="text-white font-semibold">{activeSummary.port.id}</span>
              <span aria-hidden="true">·</span>
              <span>{activeSummary.port.slotPort}</span>
              <span aria-hidden="true">·</span>
              <span>{activeSummary.port.speed}</span>
              <span aria-hidden="true">·</span>
              <span>{activeBuffer.length} samples</span>
            </div>
          )}
        </div>

        {/* Layout Mode, Channel Toggles & Buffer Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Channel Visibility Toggles */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => toggleChannel('power')}
              aria-pressed={showOpticalPower}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                showOpticalPower
                  ? 'bg-emerald-600/30 text-emerald-200 border border-emerald-400/40'
                  : 'text-[#8B83B8] hover:text-white border border-transparent'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Optical (dBm)</span>
            </button>
            <button
              type="button"
              onClick={() => toggleChannel('temp')}
              aria-pressed={showTemperature}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                showTemperature
                  ? 'bg-amber-600/30 text-amber-200 border border-amber-400/40'
                  : 'text-[#8B83B8] hover:text-white border border-transparent'
              }`}
            >
              <Thermometer className="w-3.5 h-3.5" />
              <span>Temp (°C)</span>
            </button>
            <button
              type="button"
              onClick={() => toggleChannel('bw')}
              aria-pressed={showBandwidth}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                showBandwidth
                  ? 'bg-cyan-600/30 text-cyan-200 border border-cyan-400/40'
                  : 'text-[#8B83B8] hover:text-white border border-transparent'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>Bandwidth (Mbps)</span>
            </button>
          </div>

          {/* Focused vs All Ports Matrix */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => setLayoutMode('focused')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                layoutMode === 'focused'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Focused Port</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('matrix')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                layoutMode === 'matrix'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>All Ports Grid</span>
            </button>
          </div>

          {/* Sample Window Selector & Reset */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => setWindowPoints(30)}
              className={`px-2 py-1.5 rounded-md text-xs font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                windowPoints === 30 ? 'bg-[#251E5D] text-white' : 'text-[#8B83B8] hover:text-white'
              }`}
            >
              45s
            </button>
            <button
              type="button"
              onClick={() => setWindowPoints(60)}
              className={`px-2 py-1.5 rounded-md text-xs font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                windowPoints === 60 ? 'bg-[#251E5D] text-white' : 'text-[#8B83B8] hover:text-white'
              }`}
            >
              90s
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetBuffers}
            title="Reset live telemetry buffers"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0D0926] hover:bg-[#1E1750] border border-[#2C2366] text-xs font-medium text-[#C4BEE8] hover:text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {layoutMode === 'focused' && activeSummary ? (
        <div className="space-y-4">
          {/* Per-SFP Port Tabs with Live Quick Telemetry */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {sfpSummaries.map((s) => {
              const buf = portStreams[s.port.id] || [];
              const last = buf[buf.length - 1];
              const isSelected = activeSummary.port.id === s.port.id;
              const liveTemp = last?.temperatureC ?? s.port.temperatureC;
              const liveTx = last?.txPowerDbm ?? s.port.txPowerDbm;
              const liveTotal = last?.totalMbps ?? s.totalMbps;
              return (
                <button
                  key={s.port.id}
                  type="button"
                  onClick={() => {
                    setFocusedPortId(s.port.id);
                    onSelectPortId(s.port.id);
                  }}
                  className={`text-left rounded-lg px-3 py-2 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    isSelected
                      ? 'bg-[#1D164E] border-cyan-400/70'
                      : 'bg-[#0D0926] border-[#251E58] hover:border-[#3E3394]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono text-xs">
                    <span className="font-semibold text-white">{s.port.id}</span>
                    <span
                      className={
                        s.port.status === 'Up' ? 'text-emerald-300' : 'text-rose-300'
                      }
                    >
                      {s.port.status}
                    </span>
                  </div>
                  <div className="mt-1 font-mono tabular-nums text-[11px] text-[#9E97C8] truncate">
                    {liveTx !== null ? `${liveTx.toFixed(1)}dBm` : '--'} ·{' '}
                    {liveTemp !== null ? `${liveTemp.toFixed(1)}°C` : '--'}
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-cyan-300 truncate">
                    {liveTotal.toFixed(1)} Mbps
                  </div>
                </button>
              );
            })}
          </div>

          {/* Synchronized Hardware Telemetry Strip for Focused SFP */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg bg-[#09061A] border border-[#241C55] p-3.5">
            <div className="space-y-0.5">
              <div className="text-[11px] text-[#9E97C8]">Optical Tx / OLT Rx</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-semibold text-white">
                {latestPoint?.txPowerDbm !== null && latestPoint?.txPowerDbm !== undefined
                  ? `${latestPoint.txPowerDbm > 0 ? '+' : ''}${latestPoint.txPowerDbm.toFixed(2)}`
                  : '--'}{' '}
                <span className="text-xs text-[#8B83B8]">/</span>{' '}
                <span className="text-cyan-300">
                  {latestPoint?.rxPowerDbm !== null && latestPoint?.rxPowerDbm !== undefined
                    ? `${latestPoint.rxPowerDbm.toFixed(2)}`
                    : '--'}
                </span>{' '}
                <span className="text-xs font-normal text-[#9E97C8]">dBm</span>
              </div>
              <div
                className={`text-[11px] font-mono ${
                  getOpticalRxLabel(
                    latestPoint?.rxPowerDbm ?? activeSummary.port.rxPowerDbm,
                    activeSummary.port.status
                  ).tone
                }`}
              >
                {
                  getOpticalRxLabel(
                    latestPoint?.rxPowerDbm ?? activeSummary.port.rxPowerDbm,
                    activeSummary.port.status
                  ).label
                }{' '}
                · Threshold -27.0 dBm
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[11px] text-[#9E97C8]">Transceiver Temp</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-semibold text-amber-300">
                {latestPoint?.temperatureC !== null && latestPoint?.temperatureC !== undefined
                  ? `${latestPoint.temperatureC.toFixed(1)}`
                  : '--'}{' '}
                <span className="text-xs font-normal text-[#9E97C8]">°C</span>
              </div>
              <div
                className={`text-[11px] font-mono ${
                  getThermalLabel(latestPoint?.temperatureC ?? activeSummary.port.temperatureC).tone
                }`}
              >
                {getThermalLabel(latestPoint?.temperatureC ?? activeSummary.port.temperatureC).label}{' '}
                · Limit 65.0°C
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[11px] text-[#9E97C8]">Live Port Bandwidth</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-semibold text-cyan-300">
                {latestPoint ? latestPoint.totalMbps.toFixed(1) : activeSummary.totalMbps.toFixed(1)}{' '}
                <span className="text-xs font-normal text-[#9E97C8]">Mbps</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#9E97C8]">
                Down {latestPoint ? latestPoint.downloadMbps.toFixed(1) : '0.0'} · Up{' '}
                {latestPoint ? latestPoint.uploadMbps.toFixed(1) : '0.0'} Mbps
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-[11px] text-[#9E97C8]">DDM Supply &amp; Bias</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-semibold text-white">
                {activeSummary.port.voltageV !== null
                  ? `${activeSummary.port.voltageV.toFixed(2)} V`
                  : '--'}{' '}
                <span className="text-xs text-[#8B83B8]">·</span>{' '}
                <span className="text-emerald-300">
                  {activeSummary.port.biasMa !== null
                    ? `${activeSummary.port.biasMa.toFixed(1)} mA`
                    : '--'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#9E97C8]">
                CRC {activeSummary.port.crcErrors} · Drops {activeSummary.port.dropErrors}
              </div>
            </div>
          </div>

          {/* Synchronized Multi-Strip Recharts Oscilloscope (syncId links crosshairs across all 3 channels) */}
          <div className="space-y-3">
            {showOpticalPower && (
              <div className="rounded-lg bg-[#09061A] border border-[#241C55] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-medium text-white flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Channel 1 · Optical Power Stream ({activeSummary.port.id})</span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums">
                    <span className="text-emerald-300">
                      ● Tx:{' '}
                      {latestPoint?.txPowerDbm !== null && latestPoint?.txPowerDbm !== undefined
                        ? `${latestPoint.txPowerDbm.toFixed(2)} dBm`
                        : '--'}
                    </span>
                    <span className="text-cyan-300">
                      ● OLT Rx:{' '}
                      {latestPoint?.rxPowerDbm !== null && latestPoint?.rxPowerDbm !== undefined
                        ? `${latestPoint.rxPowerDbm.toFixed(2)} dBm`
                        : '--'}
                    </span>
                  </div>
                </div>
                <div className="h-[170px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={activeBuffer}
                      syncId="sfp-port-telemetry-sync"
                      margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                      <XAxis
                        dataKey="time"
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                      />
                      <YAxis
                        domain={[-35, 10]}
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                        unit=" dBm"
                        width={60}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0D0926',
                          borderColor: '#3B3085',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontFamily: 'monospace',
                        }}
                      />
                      <ReferenceLine
                        y={-27}
                        stroke="#F43F5E"
                        strokeDasharray="4 4"
                        label={{ value: 'LOS -27 dBm', fill: '#FDA4AF', fontSize: 10 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="txPowerDbm"
                        name="Tx Power (dBm)"
                        stroke="#10B981"
                        strokeWidth={2.2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="rxPowerDbm"
                        name="OLT Rx Power (dBm)"
                        stroke="#06B6D4"
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {showTemperature && (
              <div className="rounded-lg bg-[#09061A] border border-[#241C55] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-medium text-white flex items-center gap-2">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>Channel 2 · SFP Laser Temperature ({activeSummary.port.id})</span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums">
                    <span className="text-amber-300">
                      ● Temp:{' '}
                      {latestPoint?.temperatureC !== null && latestPoint?.temperatureC !== undefined
                        ? `${latestPoint.temperatureC.toFixed(1)} °C`
                        : '--'}
                    </span>
                    <span className="text-rose-300">-- Alert Threshold: 65.0 °C</span>
                  </div>
                </div>
                <div className="h-[155px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={activeBuffer}
                      syncId="sfp-port-telemetry-sync"
                      margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="sfpTempGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                      <XAxis
                        dataKey="time"
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                      />
                      <YAxis
                        domain={[20, 75]}
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                        unit=" °C"
                        width={60}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0D0926',
                          borderColor: '#3B3085',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontFamily: 'monospace',
                        }}
                      />
                      <ReferenceLine
                        y={65}
                        stroke="#F43F5E"
                        strokeDasharray="4 4"
                        label={{ value: 'Max 65°C', fill: '#FDA4AF', fontSize: 10 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="temperatureC"
                        name="SFP Temp (°C)"
                        stroke="#F59E0B"
                        strokeWidth={2.2}
                        fill="url(#sfpTempGrad)"
                        connectNulls
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {showBandwidth && (
              <div className="rounded-lg bg-[#09061A] border border-[#241C55] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-medium text-white flex items-center gap-2">
                    <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Channel 3 · Bandwidth Throughput ({activeSummary.port.id})</span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums">
                    <span className="text-cyan-300">
                      ● Total: {latestPoint ? `${latestPoint.totalMbps.toFixed(1)} Mbps` : '--'}
                    </span>
                    <span className="text-emerald-300">
                      ● Down: {latestPoint ? `${latestPoint.downloadMbps.toFixed(1)} Mbps` : '--'}
                    </span>
                    <span className="text-violet-300">
                      ● Up: {latestPoint ? `${latestPoint.uploadMbps.toFixed(1)} Mbps` : '--'}
                    </span>
                  </div>
                </div>
                <div className="h-[175px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={activeBuffer}
                      syncId="sfp-port-telemetry-sync"
                      margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="sfpPortTotalBwGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                      <XAxis
                        dataKey="time"
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                      />
                      <YAxis
                        tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                        stroke="#2B2264"
                        unit=" M"
                        width={60}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0D0926',
                          borderColor: '#3B3085',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontFamily: 'monospace',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="totalMbps"
                        name="Total BW (Mbps)"
                        stroke="#06B6D4"
                        strokeWidth={2.2}
                        fill="url(#sfpPortTotalBwGrad)"
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="downloadMbps"
                        name="Download (Mbps)"
                        stroke="#10B981"
                        strokeWidth={1.8}
                        dot={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="uploadMbps"
                        name="Upload (Mbps)"
                        stroke="#A855F7"
                        strokeWidth={1.8}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* All SFP Ports Multi-Card Live Grid: Every port simultaneously renders Optical dBm, Temp °C, and Mbps */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {sfpSummaries.map((s) => {
            const buf = portStreams[s.port.id] || [];
            const last = buf[buf.length - 1];
            const isFocused = focusedPortId === s.port.id;
            return (
              <div
                key={s.port.id}
                onClick={() => {
                  setFocusedPortId(s.port.id);
                  onSelectPortId(s.port.id);
                  setLayoutMode('focused');
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFocusedPortId(s.port.id);
                    onSelectPortId(s.port.id);
                    setLayoutMode('focused');
                  }
                }}
                className={`rounded-lg bg-[#09061A] border p-3 space-y-2.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  isFocused
                    ? 'border-cyan-400/60'
                    : 'border-[#241C55] hover:border-[#3E3394]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-semibold text-white">
                      {s.port.id}{' '}
                      <span className="font-normal text-[#8B83B8]">· {s.port.speed}</span>
                    </div>
                    <div className="text-[11px] text-[#9E97C8] truncate">{s.port.slotPort}</div>
                  </div>
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      s.port.status === 'Up' ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {s.port.status === 'Up' ? '● Up' : `✖ ${s.port.status}`}
                  </span>
                </div>

                {/* Live Tri-Metric Numeric Readout */}
                <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums text-[11px] border-y border-[#1E1747] py-1.5">
                  <div>
                    <div className="text-[#8B83B8] text-[10px]">Tx / Rx</div>
                    <div className="text-emerald-300 font-semibold">
                      {last?.txPowerDbm !== null && last?.txPowerDbm !== undefined
                        ? `${last.txPowerDbm.toFixed(1)}`
                        : '--'}
                      /
                      <span className="text-cyan-300">
                        {last?.rxPowerDbm !== null && last?.rxPowerDbm !== undefined
                          ? `${last.rxPowerDbm.toFixed(1)}`
                          : '--'}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8B83B8] text-[10px]">Temp</div>
                    <div className="text-amber-300 font-semibold">
                      {last?.temperatureC !== null && last?.temperatureC !== undefined
                        ? `${last.temperatureC.toFixed(1)}°C`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#8B83B8] text-[10px]">Total BW</div>
                    <div className="text-cyan-300 font-semibold">
                      {last ? `${last.totalMbps.toFixed(1)}M` : '--'}
                    </div>
                  </div>
                </div>

                <div className="h-[145px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={buf} margin={{ top: 6, right: 4, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="2 2" stroke="#1E1747" />
                      <XAxis dataKey="time" hide />
                      {showBandwidth && (
                        <YAxis
                          yAxisId="bw"
                          tick={{ fill: '#67E8F9', fontSize: 9, fontFamily: 'monospace' }}
                          stroke="#1E1747"
                          width={38}
                        />
                      )}
                      {(showOpticalPower || showTemperature) && (
                        <YAxis
                          yAxisId="phys"
                          orientation="right"
                          domain={[-35, 75]}
                          tick={{ fill: '#FCD34D', fontSize: 9, fontFamily: 'monospace' }}
                          stroke="#1E1747"
                          width={34}
                        />
                      )}
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0D0926',
                          borderColor: '#3B3085',
                          borderRadius: '8px',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                        }}
                      />
                      {showBandwidth && (
                        <Area
                          yAxisId="bw"
                          type="monotone"
                          dataKey="totalMbps"
                          name="BW (Mbps)"
                          stroke="#06B6D4"
                          fill="#06B6D4"
                          fillOpacity={0.18}
                          strokeWidth={1.8}
                          isAnimationActive={false}
                        />
                      )}
                      {showOpticalPower && (
                        <Line
                          yAxisId="phys"
                          type="monotone"
                          dataKey="rxPowerDbm"
                          name="Rx (dBm)"
                          stroke="#10B981"
                          strokeWidth={1.6}
                          dot={false}
                          connectNulls
                          isAnimationActive={false}
                        />
                      )}
                      {showTemperature && (
                        <Line
                          yAxisId="phys"
                          type="monotone"
                          dataKey="temperatureC"
                          name="Temp (°C)"
                          stroke="#F59E0B"
                          strokeWidth={1.6}
                          dot={false}
                          connectNulls
                          isAnimationActive={false}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
