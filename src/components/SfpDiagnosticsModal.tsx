import React, { useEffect, useId, useMemo } from 'react';
import { area as d3Area, curveMonotoneX, line as d3Line, scaleLinear } from 'd3';
import {
  Activity,
  Clock,
  Flame,
  Gauge,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  X,
  Zap,
} from 'lucide-react';
import { OltPort, OltSystemInfo, PonBandwidthSample } from '../types/olt';

interface SfpDiagnosticsModalProps {
  port: OltPort;
  systemInfo?: OltSystemInfo | null;
  ponHistory: PonBandwidthSample[];
  isLive: boolean;
  onClose: () => void;
}

function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0m';
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export const SfpDiagnosticsModal: React.FC<SfpDiagnosticsModalProps> = ({
  port,
  systemInfo,
  ponHistory,
  isLive,
  onClose,
}) => {
  const gradId = useId().replace(/:/g, '');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const tempSeries = useMemo(() => {
    if (ponHistory.length === 0) return [];
    const latestTs = ponHistory[ponHistory.length - 1]?.timestampMs ?? Date.now();
    const cutoff = latestTs - 30 * 60 * 1000;
    const within30m = ponHistory.filter((s) => (s.timestampMs ?? latestTs) >= cutoff);
    const source = within30m.length > 0 ? within30m : ponHistory;
    const pts = source
      .map((s) => ({
        time: s.time,
        tempC: s.perSfp?.[port.id]?.temperatureC ?? port.temperatureC,
      }))
      .filter((pt): pt is { time: string; tempC: number } =>
        pt.tempC !== null && Number.isFinite(pt.tempC)
      );
    if (pts.length === 1) return [pts[0], pts[0]];
    if (pts.length > 48) {
      const step = (pts.length - 1) / 47;
      return Array.from({ length: 48 }, (_, idx) => pts[Math.round(idx * step)]);
    }
    return pts;
  }, [ponHistory, port.id, port.temperatureC]);

  const diagnostics = useMemo(() => {
    const latestTemp =
      tempSeries.length > 0
        ? tempSeries[tempSeries.length - 1].tempC
        : port.temperatureC ?? systemInfo?.temperatureC ?? null;
    const tempSource =
      port.temperatureC !== null
        ? 'Port SFP Sensor'
        : systemInfo?.temperatureC !== undefined
        ? 'OLT Chassis Fallback'
        : 'Unavailable';

    const uptimeSec = systemInfo?.uptimeSeconds ?? 0;
    const uptimeDays = uptimeSec / 86400;
    const voltageV = port.voltageV;
    const biasMa = port.biasMa;
    const isUp = port.status === 'Up';

    // Thermal penalty (Arrhenius acceleration above 45°C)
    let thermalPenalty = 0;
    let thermalLabel = 'Optimal';
    let thermalSeverity: 'good' | 'warn' | 'crit' = 'good';
    if (latestTemp !== null) {
      if (latestTemp > 65) {
        thermalPenalty = Math.min(45, 26 + (latestTemp - 65) * 2.8);
        thermalLabel = 'Critical Overheat';
        thermalSeverity = 'crit';
      } else if (latestTemp > 55) {
        thermalPenalty = 8 + (latestTemp - 55) * 1.8;
        thermalLabel = 'Elevated Heat';
        thermalSeverity = 'warn';
      } else if (latestTemp > 45) {
        thermalPenalty = (latestTemp - 45) * 0.8;
        thermalLabel = 'Warm Band';
        thermalSeverity = 'good';
      }
    }

    // Continuous uptime + thermal wear penalty
    const uptimeWearPenalty = Math.min(
      14,
      Math.floor(uptimeDays / 30) * 1.4 +
        (latestTemp !== null && latestTemp > 50
          ? Math.min(9, uptimeDays * 0.14)
          : uptimeDays * 0.03)
    );

    // Optical supply voltage (nominal 3.30V +/- 5%: 3.14V - 3.47V)
    let voltagePenalty = 0;
    let voltageStatus = 'DDM Not Reported';
    let voltageSeverity: 'good' | 'warn' | 'crit' | 'muted' = 'muted';
    if (voltageV !== null && Number.isFinite(voltageV)) {
      if (voltageV < 3.0 || voltageV > 3.6) {
        voltagePenalty = 22;
        voltageStatus = voltageV < 3.0 ? 'Critical Undervoltage' : 'Critical Overvoltage';
        voltageSeverity = 'crit';
      } else if (voltageV < 3.14 || voltageV > 3.47) {
        voltagePenalty = 10;
        voltageStatus = voltageV < 3.14 ? 'Low Rail Drift' : 'High Rail Drift';
        voltageSeverity = 'warn';
      } else {
        voltageStatus = 'Nominal 3.3V Rail';
        voltageSeverity = 'good';
      }
    }

    // Laser bias current (normal <= 45mA, aging > 60mA)
    let biasPenalty = 0;
    let biasStatus = 'DDM Not Reported';
    let biasSeverity: 'good' | 'warn' | 'crit' | 'muted' = 'muted';
    if (biasMa !== null && Number.isFinite(biasMa)) {
      if (biasMa > 65) {
        biasPenalty = 22;
        biasStatus = 'High Laser Aging';
        biasSeverity = 'crit';
      } else if (biasMa > 45) {
        biasPenalty = Math.min(14, (biasMa - 45) * 0.7);
        biasStatus = 'Elevated Drive';
        biasSeverity = 'warn';
      } else {
        biasStatus = 'Optimal Drive Current';
        biasSeverity = 'good';
      }
    }

    const errorPenalty =
      port.crcErrors > 5 || port.dropErrors > 5
        ? Math.min(10, Math.round((port.crcErrors + port.dropErrors) / 4))
        : 0;

    const rawScore =
      100 - thermalPenalty - uptimeWearPenalty - voltagePenalty - biasPenalty - errorPenalty;
    const healthScore = Math.max(5, Math.min(100, Math.round(rawScore)));

    const healthGrade =
      healthScore >= 85
        ? 'Healthy Lifespan'
        : healthScore >= 65
        ? 'Degrading / Watch'
        : 'Replace Recommended';
    const scoreColor =
      healthScore >= 85 ? '#10B981' : healthScore >= 65 ? '#F59E0B' : '#F43F5E';
    const scoreTextClass =
      healthScore >= 85
        ? 'text-emerald-300'
        : healthScore >= 65
        ? 'text-amber-300'
        : 'text-rose-300';

    // Estimated remaining transceiver life (5.0 yr baseline adjusted by thermal acceleration & score)
    const tempAccel =
      latestTemp !== null && latestTemp > 45 ? Math.pow(1.06, latestTemp - 45) : 1;
    const estRemainingYears = Number(
      Math.max(0.3, Math.min(5.0, (5.0 * (healthScore / 100)) / tempAccel)).toFixed(1)
    );

    return {
      isUp,
      latestTemp,
      tempSource,
      uptimeSec,
      uptimeDays: Number(uptimeDays.toFixed(1)),
      voltageV,
      voltageStatus,
      voltageSeverity,
      biasMa,
      biasStatus,
      biasSeverity,
      thermalPenalty: Number(thermalPenalty.toFixed(1)),
      thermalLabel,
      thermalSeverity,
      uptimeWearPenalty: Number(uptimeWearPenalty.toFixed(1)),
      voltagePenalty,
      biasPenalty: Number(biasPenalty.toFixed(1)),
      errorPenalty,
      healthScore,
      healthGrade,
      scoreColor,
      scoreTextClass,
      estRemainingYears,
    };
  }, [port, systemInfo, tempSeries]);

  // Mini D3 temperature trend geometry
  const tempSpark = useMemo(() => {
    if (tempSeries.length === 0) return null;
    const w = 260;
    const h = 44;
    const padX = 4;
    const padY = 5;
    const vals = tempSeries.map((p) => p.tempC);
    const minT = Math.min(...vals);
    const maxT = Math.max(...vals);
    const span = Math.max(2, maxT - minT);
    const xScale = scaleLinear()
      .domain([0, Math.max(1, tempSeries.length - 1)])
      .range([padX, w - padX]);
    const yScale = scaleLinear()
      .domain([minT - span * 0.2, maxT + span * 0.2])
      .range([h - padY, padY]);
    const lineGen = d3Line<{ time: string; tempC: number }>()
      .x((_, i) => xScale(i))
      .y((d) => yScale(d.tempC))
      .curve(curveMonotoneX);
    const areaGen = d3Area<{ time: string; tempC: number }>()
      .x((_, i) => xScale(i))
      .y0(h - padY)
      .y1((d) => yScale(d.tempC))
      .curve(curveMonotoneX);

    return {
      w,
      h,
      minT,
      maxT,
      linePath: lineGen(tempSeries) || '',
      areaPath: areaGen(tempSeries) || '',
      lastX: xScale(tempSeries.length - 1),
      lastY: yScale(tempSeries[tempSeries.length - 1].tempC),
    };
  }, [tempSeries]);

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - diagnostics.healthScore / 100);

  const voltPct =
    diagnostics.voltageV !== null
      ? Math.max(2, Math.min(98, ((diagnostics.voltageV - 2.9) / (3.7 - 2.9)) * 100))
      : null;
  const biasPct =
    diagnostics.biasMa !== null
      ? Math.max(2, Math.min(98, (diagnostics.biasMa / 80) * 100))
      : null;
  const tempPct =
    diagnostics.latestTemp !== null
      ? Math.max(2, Math.min(98, ((diagnostics.latestTemp - 10) / (85 - 10)) * 100))
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sfp-diagnostics-modal-title"
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl bg-[#140E38] border border-[#3B3085] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#2B2363]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="sfp-diagnostics-modal-title"
                className="text-base font-semibold text-white font-mono"
              >
                {port.id} · SFP Diagnostics ({port.slotPort})
                {port.alias ? (
                  <span className="font-sans text-sm font-medium text-cyan-300"> · {port.alias}</span>
                ) : null}
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  diagnostics.isUp
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>{port.status.toUpperCase()}</span>
              </span>
            </div>
            <p className="text-xs text-[#9E97C8] mt-1">
              Optical Supply Voltage, Laser Bias Current &amp; Thermal/Uptime Lifetime Health ·{' '}
              <span className="font-mono text-cyan-300">
                {isLive ? 'Live 3.5s Telemetry' : 'Snapshot Mode'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SFP Diagnostics"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Lifetime Health Score Hero Card */}
          <section className="rounded-xl bg-[#09061A] border border-cyan-500/35 p-4 flex flex-col sm:flex-row items-center gap-5">
            <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#1E174B"
                  strokeWidth="9"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke={diagnostics.scoreColor}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center font-mono tabular-nums">
                <span className={`text-2xl font-bold ${diagnostics.scoreTextClass}`}>
                  {diagnostics.healthScore}%
                </span>
                <span className="text-[9.5px] text-[#9E97C8] uppercase">Health</span>
              </div>
            </div>

            <div className="flex-1 min-w-0 space-y-2.5 w-full">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {diagnostics.healthScore >= 85 ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                  )}
                  <span className="text-sm font-semibold text-white">
                    SFP Lifetime Health Score — {diagnostics.healthGrade}
                  </span>
                </div>
                <span className="text-xs font-mono text-cyan-300 tabular-nums">
                  Est. {diagnostics.estRemainingYears} yrs remaining
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
                <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                  <div className="flex items-center gap-1 text-[10px] font-sans text-[#9E97C8]">
                    <Clock className="w-3 h-3 text-cyan-400" />
                    <span>Chassis Uptime</span>
                  </div>
                  <div className="text-white font-semibold mt-0.5 truncate">
                    {formatDuration(diagnostics.uptimeSec)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                  <div className="flex items-center gap-1 text-[10px] font-sans text-[#9E97C8]">
                    <Thermometer className="w-3 h-3 text-amber-400" />
                    <span>Case Temp</span>
                  </div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      diagnostics.thermalSeverity === 'crit'
                        ? 'text-rose-300'
                        : diagnostics.thermalSeverity === 'warn'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {diagnostics.latestTemp !== null
                      ? `${diagnostics.latestTemp.toFixed(1)} °C`
                      : '--'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                  <div className="flex items-center gap-1 text-[10px] font-sans text-[#9E97C8]">
                    <Gauge className="w-3 h-3 text-violet-400" />
                    <span>CRC / Drops</span>
                  </div>
                  <div className="text-white font-semibold mt-0.5">
                    {port.crcErrors} / {port.dropErrors}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Real-Time Optical Voltage & Laser Bias Current Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Optical Supply Voltage */}
            <div className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  <span>Optical Voltage (VCC)</span>
                </div>
                <span
                  className={`text-[11px] font-mono font-semibold ${
                    diagnostics.voltageSeverity === 'good'
                      ? 'text-emerald-300'
                      : diagnostics.voltageSeverity === 'warn'
                      ? 'text-amber-300'
                      : diagnostics.voltageSeverity === 'crit'
                      ? 'text-rose-300'
                      : 'text-slate-400'
                  }`}
                >
                  {diagnostics.voltageStatus}
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-white">
                  {diagnostics.voltageV !== null
                    ? `${diagnostics.voltageV.toFixed(2)} V`
                    : '--'}
                </span>
                <span className="text-[11px] text-[#9E97C8]">Spec: 3.14V – 3.47V</span>
              </div>

              <div className="space-y-1">
                <div className="relative h-2 rounded-full bg-[#191242] overflow-hidden">
                  <div
                    className="absolute inset-y-0 bg-emerald-500/25 border-x border-emerald-400/45"
                    style={{ left: '30%', width: '41%' }}
                  />
                  {voltPct !== null && (
                    <div
                      className={`absolute top-0 bottom-0 w-2 rounded-full -translate-x-1/2 ${
                        diagnostics.voltageSeverity === 'crit'
                          ? 'bg-rose-400'
                          : diagnostics.voltageSeverity === 'warn'
                          ? 'bg-amber-400'
                          : 'bg-cyan-300'
                      }`}
                      style={{ left: `${voltPct}%` }}
                    />
                  )}
                </div>
                <div className="flex justify-between text-[9.5px] font-mono text-[#8B83B8] tabular-nums">
                  <span>2.90V</span>
                  <span>3.30V Nominal</span>
                  <span>3.70V</span>
                </div>
              </div>
            </div>

            {/* Laser Bias Current */}
            <div className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Activity className="w-4 h-4 text-violet-400" />
                  <span>Laser Bias Current</span>
                </div>
                <span
                  className={`text-[11px] font-mono font-semibold ${
                    diagnostics.biasSeverity === 'good'
                      ? 'text-emerald-300'
                      : diagnostics.biasSeverity === 'warn'
                      ? 'text-amber-300'
                      : diagnostics.biasSeverity === 'crit'
                      ? 'text-rose-300'
                      : 'text-slate-400'
                  }`}
                >
                  {diagnostics.biasStatus}
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-white">
                  {diagnostics.biasMa !== null ? `${diagnostics.biasMa.toFixed(1)} mA` : '--'}
                </span>
                <span className="text-[11px] text-[#9E97C8]">Optimal: 8 – 45 mA</span>
              </div>

              <div className="space-y-1">
                <div className="relative h-2 rounded-full bg-[#191242] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${biasPct ?? 0}%`,
                      backgroundColor:
                        diagnostics.biasSeverity === 'crit'
                          ? '#F43F5E'
                          : diagnostics.biasSeverity === 'warn'
                          ? '#F59E0B'
                          : '#38BDF8',
                    }}
                  />
                </div>
                <div className="flex justify-between text-[9.5px] font-mono text-[#8B83B8] tabular-nums">
                  <span>0 mA</span>
                  <span>45 mA Warn</span>
                  <span>80 mA Max</span>
                </div>
              </div>
            </div>
          </div>

          {/* Thermal Profile & 30m Temperature Sparkline */}
          <section className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Flame className="w-4 h-4 text-amber-400" />
                <span>Thermal Profile &amp; 30m Temperature Stability</span>
              </div>
              <span className="text-[11px] font-mono text-[#9E97C8]">
                Source: {diagnostics.tempSource} · {diagnostics.thermalLabel}
              </span>
            </div>

            <div className="space-y-1">
              <div className="relative h-2 rounded-full bg-[#191242] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${tempPct ?? 0}%`,
                    backgroundColor:
                      diagnostics.thermalSeverity === 'crit'
                        ? '#F43F5E'
                        : diagnostics.thermalSeverity === 'warn'
                        ? '#F59E0B'
                        : '#10B981',
                  }}
                />
              </div>
              <div className="flex justify-between text-[9.5px] font-mono text-[#8B83B8] tabular-nums">
                <span>10°C</span>
                <span>45°C Optimal</span>
                <span>65°C+ Stress</span>
                <span>85°C Max</span>
              </div>
            </div>

            {tempSpark ? (
              <div className="space-y-1 pt-1 border-t border-[#1D1646]">
                <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9E97C8] tabular-nums">
                  <span>30m Temperature Trend</span>
                  <span>
                    {tempSpark.minT.toFixed(1)}°C .. {tempSpark.maxT.toFixed(1)}°C
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${tempSpark.w} ${tempSpark.h}`}
                  className="w-full h-[44px] block overflow-visible"
                  role="img"
                  aria-label={`${port.id} 30 minute transceiver temperature trend`}
                >
                  <defs>
                    <linearGradient id={`temp-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FB923C" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#FB923C" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <path d={tempSpark.areaPath} fill={`url(#temp-${gradId})`} />
                  <path
                    d={tempSpark.linePath}
                    fill="none"
                    stroke="#FB923C"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={tempSpark.lastX}
                    cy={tempSpark.lastY}
                    r={2.5}
                    fill="#FB923C"
                    stroke="#09061A"
                    strokeWidth={1}
                  />
                </svg>
              </div>
            ) : (
              <div className="text-[11px] font-mono text-slate-400 pt-1">
                No historical thermal samples recorded for this port yet.
              </div>
            )}
          </section>

          {/* Lifetime Health Factor Breakdown */}
          <section className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-2">
            <div className="text-xs font-semibold text-white">Health Score Factor Breakdown</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-2.5 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Thermal Stress</div>
                <div className="text-white font-semibold mt-0.5">
                  {diagnostics.thermalPenalty === 0 ? '0 pts' : `-${diagnostics.thermalPenalty} pts`}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-2.5 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Uptime Aging</div>
                <div className="text-white font-semibold mt-0.5">
                  {diagnostics.uptimeWearPenalty === 0
                    ? '0 pts'
                    : `-${diagnostics.uptimeWearPenalty} pts`}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-2.5 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">VCC / Bias Wear</div>
                <div className="text-white font-semibold mt-0.5">
                  {diagnostics.voltagePenalty + diagnostics.biasPenalty === 0
                    ? '0 pts'
                    : `-${(diagnostics.voltagePenalty + diagnostics.biasPenalty).toFixed(1)} pts`}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-2.5 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Link Error Impact</div>
                <div className="text-white font-semibold mt-0.5">
                  {diagnostics.errorPenalty === 0 ? '0 pts' : `-${diagnostics.errorPenalty} pts`}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[#2B2363] bg-[#0D0926] rounded-b-xl">
          <span className="text-[11px] font-mono text-[#9E97C8]">
            MSA SFF-8472 Digital Diagnostic Monitoring (DDM)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-white border border-[#3E3394] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
