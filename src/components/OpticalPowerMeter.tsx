import React, { useEffect, useMemo, useState } from 'react';
import { arc as d3Arc, scaleLinear } from 'd3';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Layers,
  Maximize2,
  Network,
  Radio,
  Stethoscope,
} from 'lucide-react';
import { OltPort, PonBandwidthSample, PonThresholdConfig } from '../types/olt';
import { getEffectivePonThreshold } from '../utils/ponThresholds';
import { isUplinkPort } from '../utils/uplinkTelemetry';
import { RxPowerSparkline, RxSparklinePoint } from './RxPowerSparkline';
import { PortAliasBar } from './PortAliasBar';

interface OpticalPowerMeterProps {
  ports: OltPort[];
  ponHistory?: PonBandwidthSample[];
  fallbackRxByPortId?: Record<string, number | null>;
  thresholds: PonThresholdConfig;
  selectedPortId: string;
  onSelectPortId: (portId: string) => void;
  onExpandPort?: (portId: string) => void;
  onDiagnosticsPort?: (portId: string) => void;
  onSaveAlias?: (portId: string, alias: string) => void;
  isStreaming: boolean;
  isDemoMode?: boolean;
  groupByRole?: boolean;
  showUplinkRole?: boolean;
  showAccessRole?: boolean;
}

type MeterChannel = 'rx' | 'tx';
type HealthFilter = 'all' | 'alerts' | 'normal';

interface OpticalZoneAssessment {
  state: 'normal' | 'low' | 'critical' | 'high' | 'offline';
  label: string;
  colorHex: string;
  textClass: string;
  borderClass: string;
}

const ARC_START_RAD = (-120 * Math.PI) / 180;
const ARC_END_RAD = (120 * Math.PI) / 180;

function assessOpticalState(
  dbm: number | null,
  portStatus: OltPort['status'],
  channel: MeterChannel,
  minRxNormal: number,
  maxRxNormal: number,
  isUplink = false
): OpticalZoneAssessment {
  if (portStatus !== 'Up' || dbm === null || !Number.isFinite(dbm)) {
    return {
      state: 'offline',
      label: portStatus === 'Up' ? 'No Signal' : `Port ${portStatus}`,
      colorHex: '#64748B',
      textClass: 'text-slate-400',
      borderClass: 'border-[#2C2366]',
    };
  }

  if (channel === 'rx') {
    const criticalFloor = minRxNormal - 4;
    if (dbm < criticalFloor) {
      return {
        state: 'critical',
        label: 'Critical Low / LOS',
        colorHex: '#F43F5E',
        textClass: 'text-rose-300',
        borderClass: 'border-rose-500/65',
      };
    }
    if (dbm < minRxNormal) {
      return {
        state: 'low',
        label: 'Low Signal',
        colorHex: '#F59E0B',
        textClass: 'text-amber-300',
        borderClass: 'border-amber-500/60',
      };
    }
    if (dbm > maxRxNormal) {
      return {
        state: 'high',
        label: 'High Overload',
        colorHex: '#A855F7',
        textClass: 'text-violet-300',
        borderClass: 'border-violet-500/60',
      };
    }
    return {
      state: 'normal',
      label: 'Normal',
      colorHex: '#10B981',
      textClass: 'text-emerald-300',
      borderClass: 'border-[#2C2366]',
    };
  }

  // SFP Tx laser thresholds: Ethernet Uplink (LX/LR: -8.5 to +3.0 dBm) vs PON OLT (+1.5 to +7.5 dBm)
  const critTxFloor = isUplink ? -10.5 : 0.5;
  const lowTxFloor = isUplink ? -8.5 : 1.5;
  const highTxCeil = isUplink ? 3.0 : 7.5;

  if (dbm < critTxFloor) {
    return {
      state: 'critical',
      label: 'Critical Low Tx',
      colorHex: '#F43F5E',
      textClass: 'text-rose-300',
      borderClass: 'border-rose-500/65',
    };
  }
  if (dbm < lowTxFloor) {
    return {
      state: 'low',
      label: 'Low Tx Power',
      colorHex: '#F59E0B',
      textClass: 'text-amber-300',
      borderClass: 'border-amber-500/60',
    };
  }
  if (dbm > highTxCeil) {
    return {
      state: 'high',
      label: 'High Tx Drive',
      colorHex: '#A855F7',
      textClass: 'text-violet-300',
      borderClass: 'border-violet-500/60',
    };
  }
  return {
    state: 'normal',
    label: 'Normal',
    colorHex: '#10B981',
    textClass: 'text-emerald-300',
    borderClass: 'border-[#2C2366]',
  };
}

export const OpticalPowerMeter: React.FC<OpticalPowerMeterProps> = ({
  ports,
  ponHistory = [],
  fallbackRxByPortId = {},
  thresholds,
  selectedPortId,
  onSelectPortId,
  onExpandPort,
  onDiagnosticsPort,
  onSaveAlias,
  isStreaming,
  isDemoMode = false,
  groupByRole = true,
  showUplinkRole = true,
  showAccessRole = true,
}) => {
  const [channel, setChannel] = useState<MeterChannel>('rx');
  const [healthFilter, setHealthFilter] = useState<HealthFilter>('all');
  const [liveReadings, setLiveReadings] = useState<
    Record<string, { rxDbm: number | null; txDbm: number | null }>
  >({});

  // Sync baseline readings when upstream port props update
  useEffect(() => {
    setLiveReadings(() => {
      const next: Record<string, { rxDbm: number | null; txDbm: number | null }> = {};
      for (const p of ports) {
        next[p.id] = {
          rxDbm: p.rxPowerDbm ?? null,
          txDbm: p.txPowerDbm ?? null,
        };
      }
      return next;
    });
  }, [ports]);

  // Real-time optical sampling tick synced to 3.5s telemetry cadence when stream is active
  useEffect(() => {
    if (!isStreaming || ports.length === 0) return;
    const timer = setInterval(() => {
      setLiveReadings(() => {
        const next: Record<string, { rxDbm: number | null; txDbm: number | null }> = {};
        for (const p of ports) {
          if (p.status !== 'Up' || !isDemoMode) {
            next[p.id] = { rxDbm: p.rxPowerDbm, txDbm: p.txPowerDbm };
            continue;
          }
          const rxBase = p.rxPowerDbm;
          const txBase = p.txPowerDbm;
          next[p.id] = {
            rxDbm:
              rxBase !== null && Number.isFinite(rxBase)
                ? Number((rxBase + (Math.random() - 0.5) * 0.16).toFixed(2))
                : null,
            txDbm:
              txBase !== null && Number.isFinite(txBase)
                ? Number((txBase + (Math.random() - 0.5) * 0.08).toFixed(2))
                : null,
          };
        }
        return next;
      });
    }, 3500);
    return () => clearInterval(timer);
  }, [isStreaming, ports, isDemoMode]);

  const gaugeItems = useMemo(() => {
    return ports.map((port) => {
      const reading = liveReadings[port.id] || {
        rxDbm: port.rxPowerDbm,
        txDbm: port.txPowerDbm,
      };
      const isUplink = isUplinkPort(port);
      const eff = getEffectivePonThreshold(thresholds, port.id);
      const minRxNormal = isUplink ? -20.0 : eff.minRxDbm;
      const maxRxNormal = isUplink ? -1.0 : eff.maxRxDbm;
      const activeValue = channel === 'rx' ? reading.rxDbm : reading.txDbm;
      const assessment = assessOpticalState(
        activeValue,
        port.status,
        channel,
        minRxNormal,
        maxRxNormal,
        isUplink
      );
      return {
        port,
        rxDbm: reading.rxDbm,
        txDbm: reading.txDbm,
        activeValue,
        minRxNormal,
        maxRxNormal,
        assessment,
      };
    });
  }, [ports, liveReadings, thresholds, channel]);

  const roleFilteredGaugeItems = useMemo(() => {
    return gaugeItems.filter((item) => {
      const isUplink = isUplinkPort(item.port);
      if (isUplink && !showUplinkRole) return false;
      if (!isUplink && !showAccessRole) return false;
      return true;
    });
  }, [gaugeItems, showUplinkRole, showAccessRole]);

  const counts = useMemo(() => {
    let normal = 0;
    let alerts = 0;
    for (const item of roleFilteredGaugeItems) {
      if (item.assessment.state === 'normal') normal++;
      else if (
        item.assessment.state === 'low' ||
        item.assessment.state === 'critical' ||
        item.assessment.state === 'high'
      ) {
        alerts++;
      }
    }
    return { total: roleFilteredGaugeItems.length, normal, alerts };
  }, [roleFilteredGaugeItems]);

  const rx30mByPortId = useMemo(() => {
    const map: Record<string, RxSparklinePoint[]> = {};
    if (ponHistory.length === 0) return map;
    const latestTs = ponHistory[ponHistory.length - 1]?.timestampMs ?? Date.now();
    const cutoff = latestTs - 30 * 60 * 1000;
    const within30m = ponHistory.filter((s) => (s.timestampMs ?? latestTs) >= cutoff);
    const source = within30m.length > 0 ? within30m : ponHistory;
    const maxPts = 48;
    const step = source.length > maxPts ? (source.length - 1) / (maxPts - 1) : 1;
    const sampled: PonBandwidthSample[] =
      source.length <= maxPts
        ? source
        : Array.from({ length: maxPts }, (_, idx) => source[Math.round(idx * step)]);

    for (const port of ports) {
      const fb = fallbackRxByPortId[port.id] ?? port.rxPowerDbm ?? null;
      const fbTx = port.txPowerDbm ?? null;
      map[port.id] = sampled.map((sample) => {
        const sfpPt = sample.perSfp?.[port.id];
        return {
          time: sample.time,
          rxPowerDbm:
            port.status === 'Up'
              ? sfpPt?.rxPowerDbm ?? fb
              : null,
          txPowerDbm:
            port.status === 'Up'
              ? sfpPt?.txPowerDbm ?? fbTx
              : null,
        };
      });
    }
    return map;
  }, [ponHistory, ports, fallbackRxByPortId]);

  const visibleGauges = useMemo(() => {
    if (healthFilter === 'alerts') {
      return roleFilteredGaugeItems.filter(
        (g) =>
          g.assessment.state === 'low' ||
          g.assessment.state === 'critical' ||
          g.assessment.state === 'high' ||
          g.assessment.state === 'offline'
      );
    }
    if (healthFilter === 'normal') {
      return roleFilteredGaugeItems.filter((g) => g.assessment.state === 'normal');
    }
    return roleFilteredGaugeItems;
  }, [roleFilteredGaugeItems, healthFilter]);

  const uplinkGauges = useMemo(
    () => visibleGauges.filter((g) => isUplinkPort(g.port)),
    [visibleGauges]
  );

  const accessGauges = useMemo(
    () => visibleGauges.filter((g) => !isUplinkPort(g.port)),
    [visibleGauges]
  );

  const scaleMin = channel === 'rx' ? -35 : -12;
  const scaleMax = channel === 'rx' ? 0 : 10;
  const tickValues =
    channel === 'rx' ? [-35, -29, -24, -16, -8, -1] : [-12, -8, -3, 1.5, 5.5, 10];

  // D3 linear scale mapping dBm -> radians along [-120°, +120°]
  const angleScale = useMemo(
    () =>
      scaleLinear<number>()
        .domain([scaleMin, scaleMax])
        .range([ARC_START_RAD, ARC_END_RAD])
        .clamp(true),
    [scaleMin, scaleMax]
  );

  // D3 arc generators for threshold zone bands and active live fill ring
  const zoneArcGen = useMemo(
    () =>
      d3Arc<{ startAngle: number; endAngle: number }>()
        .innerRadius(60)
        .outerRadius(69)
        .cornerRadius(2),
    []
  );

  const trackArcPath = useMemo(() => {
    const gen = d3Arc<{ startAngle: number; endAngle: number }>()
      .innerRadius(50)
      .outerRadius(58)
      .cornerRadius(4);
    return gen({ startAngle: ARC_START_RAD, endAngle: ARC_END_RAD }) || '';
  }, []);

  const activeArcGen = useMemo(
    () =>
      d3Arc<{ startAngle: number; endAngle: number }>()
        .innerRadius(50)
        .outerRadius(58)
        .cornerRadius(4),
    []
  );

  return (
    <section
      aria-label="Real-Time Optical Power Meter Gauges"
      className="space-y-3.5"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-1">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-400" />
              <span>OpticalPowerMeter · D3 SFP dBm Gauges</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-cyan-300">
              {isStreaming ? 'Live 3.5s Telemetry' : 'Paused'}
            </span>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#9E97C8] flex flex-wrap items-center gap-2">
            <span className="text-emerald-300">{counts.normal} Normal</span>
            <span aria-hidden="true">·</span>
            <span className={counts.alerts > 0 ? 'text-amber-300 font-semibold' : 'text-[#9E97C8]'}>
              {counts.alerts} Low / Threshold Alert
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {channel === 'rx'
                ? `Default Normal Rx: ${thresholds.defaultMinRxDbm} to ${thresholds.defaultMaxRxDbm} dBm`
                : 'Normal Tx: +1.5 to +7.5 dBm'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Channel Switch: OLT Rx vs SFP Tx */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => setChannel('rx')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                channel === 'rx'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Rx Power (dBm)
            </button>
            <button
              type="button"
              onClick={() => setChannel('tx')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                channel === 'tx'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Tx Laser (dBm)
            </button>
          </div>

          {/* Health Filter */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => setHealthFilter('all')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                healthFilter === 'all'
                  ? 'bg-[#251E5D] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setHealthFilter('normal')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                healthFilter === 'normal'
                  ? 'bg-emerald-600/30 text-emerald-200'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Normal ({counts.normal})
            </button>
            <button
              type="button"
              onClick={() => setHealthFilter('alerts')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                healthFilter === 'alerts'
                  ? 'bg-amber-600/30 text-amber-200'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Low / Alert ({counts.alerts})
            </button>
          </div>
        </div>
      </div>

      {/* Color-Coded Threshold Key (Unboxed Typography) */}
      <div className="flex flex-wrap items-center gap-5 px-1 text-[11px] font-mono text-[#9E97C8]">
        <span className="text-rose-300">■ Critical Low (&lt; -29 Rx / &lt; +0.5 Tx)</span>
        <span className="text-amber-300">■ Low Signal (-29 to -25 Rx / +0.5 to +1.5 Tx)</span>
        <span className="text-emerald-300">■ Normal Operating Band</span>
        <span className="text-violet-300">■ High Overload (&gt; -8 Rx / &gt; +7.5 Tx)</span>
      </div>

      {/* Single-Elevation D3 Gauge Grid */}
      {(() => {
        const renderGaugeCard = ({
          port,
          rxDbm,
          txDbm,
          activeValue,
          minRxNormal,
          maxRxNormal,
          assessment,
        }: (typeof visibleGauges)[number]) => {
          const isSelected = selectedPortId === port.id;
          const isUplink = isUplinkPort(port);
          const cx = 100;
          const cy = 92;

          // Compute D3 arc radians for each threshold band
          const criticalMax = channel === 'rx' ? minRxNormal - 4 : isUplink ? -10.5 : 0.5;
          const lowMax = channel === 'rx' ? minRxNormal : isUplink ? -8.5 : 1.5;
          const normalMax = channel === 'rx' ? maxRxNormal : isUplink ? 3.0 : 7.5;

          const radCritEnd = angleScale(criticalMax);
          const radLowEnd = angleScale(lowMax);
          const radNormEnd = angleScale(normalMax);

          const critBandPath =
            radCritEnd > ARC_START_RAD
              ? zoneArcGen({ startAngle: ARC_START_RAD, endAngle: radCritEnd }) || ''
              : '';
          const lowBandPath =
            radLowEnd > radCritEnd
              ? zoneArcGen({ startAngle: radCritEnd, endAngle: radLowEnd }) || ''
              : '';
          const normBandPath =
            radNormEnd > radLowEnd
              ? zoneArcGen({ startAngle: radLowEnd, endAngle: radNormEnd }) || ''
              : '';
          const highBandPath =
            ARC_END_RAD > radNormEnd
              ? zoneArcGen({ startAngle: radNormEnd, endAngle: ARC_END_RAD }) || ''
              : '';

          const isLiveValue = activeValue !== null && port.status === 'Up';
          const valueRad = isLiveValue ? angleScale(activeValue) : ARC_START_RAD;
          const activeFillPath =
            isLiveValue && valueRad > ARC_START_RAD
              ? activeArcGen({ startAngle: ARC_START_RAD, endAngle: valueRad }) || ''
              : '';

          // D3 radial needle endpoint (0 rad points straight up in d3.arc coordinate system)
          const needleLen = 47;
          const needleX = Math.sin(valueRad) * needleLen;
          const needleY = -Math.cos(valueRad) * needleLen;

          return (
            <div key={port.id} className="flex flex-col gap-1.5 min-w-0">
              {onSaveAlias && <PortAliasBar port={port} onSaveAlias={onSaveAlias} />}
              <div
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                onClick={() => onSelectPortId(isSelected ? 'ALL' : port.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPortId(isSelected ? 'ALL' : port.id);
                  }
                }}
                className={`text-left rounded-xl bg-[#09061A] border p-4 flex flex-col justify-between gap-2 flex-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  isSelected
                    ? 'border-cyan-400/90 ring-1 ring-cyan-400/30 bg-[#120D35]'
                    : `${assessment.borderClass} hover:border-[#493BA8]`
                }`}
              >
                {/* Top Port Header */}
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs font-semibold text-white truncate">
                        {port.id}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wide shrink-0 border ${
                          isUplink
                            ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35'
                            : 'bg-violet-500/15 text-violet-200 border-violet-400/35'
                        }`}
                      >
                        {isUplink ? 'Uplink' : 'Access'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9E97C8] truncate mt-0.5">
                      {port.alias ? (
                        <span className="text-cyan-300 font-medium">{port.alias} · </span>
                      ) : null}
                      {port.slotPort} · {port.speed}
                    </div>
                  </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold shrink-0 ${assessment.textClass}`}
                    >
                      {assessment.state === 'normal' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : assessment.state === 'offline' ? (
                        <Radio className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      <span>{assessment.label}</span>
                    </span>
                  </div>

                  {/* D3 Radial Arc Optical Power Gauge */}
                  <div className="w-full flex justify-center">
                    <svg
                      viewBox="0 0 200 134"
                      className="w-full max-w-[210px] h-auto overflow-visible"
                      role="img"
                      aria-label={`${port.id} ${channel === 'rx' ? 'Rx' : 'Tx'} optical power ${
                        activeValue !== null ? `${activeValue.toFixed(2)} dBm` : 'unavailable'
                      }`}
                    >
                      <g transform={`translate(${cx}, ${cy})`}>
                        {/* Inner Meter Track */}
                        <path d={trackArcPath} fill="#1A1344" />

                        {/* Color-Coded Threshold Zones generated by d3.arc() */}
                        {critBandPath && (
                          <path d={critBandPath} fill="#F43F5E" fillOpacity={0.78} />
                        )}
                        {lowBandPath && (
                          <path d={lowBandPath} fill="#F59E0B" fillOpacity={0.85} />
                        )}
                        {normBandPath && (
                          <path d={normBandPath} fill="#10B981" fillOpacity={0.85} />
                        )}
                        {highBandPath && (
                          <path d={highBandPath} fill="#A855F7" fillOpacity={0.78} />
                        )}

                        {/* Live Signal Fill Arc */}
                        {activeFillPath && (
                          <path d={activeFillPath} fill={assessment.colorHex} fillOpacity={0.9} />
                        )}

                        {/* D3 Linear Scale Ticks */}
                        {tickValues.map((tVal) => {
                          const rad = angleScale(tVal);
                          const sinR = Math.sin(rad);
                          const cosR = -Math.cos(rad);
                          const x1 = sinR * 44;
                          const y1 = cosR * 44;
                          const x2 = sinR * 50;
                          const y2 = cosR * 50;
                          const lx = sinR * 35;
                          const ly = cosR * 35;
                          return (
                            <g key={tVal}>
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke="#7B73A8"
                                strokeWidth={1.2}
                              />
                              <text
                                x={lx}
                                y={ly + 3}
                                textAnchor="middle"
                                fill="#9E97C8"
                                fontSize="7.8"
                                fontFamily="monospace"
                              >
                                {tVal > 0 ? `+${tVal}` : tVal}
                              </text>
                            </g>
                          );
                        })}

                        {/* Pointer Needle */}
                        <line
                          x1={0}
                          y1={0}
                          x2={needleX}
                          y2={needleY}
                          stroke={assessment.colorHex}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                        />
                        <circle
                          cx={0}
                          cy={0}
                          r={5}
                          fill="#09061A"
                          stroke={assessment.colorHex}
                          strokeWidth={2.2}
                        />

                        {/* Center Digital dBm Readout */}
                        <text
                          x={0}
                          y={24}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize="16"
                          fontWeight="700"
                          fontFamily="monospace"
                        >
                          {isLiveValue
                            ? `${activeValue > 0 ? '+' : ''}${activeValue.toFixed(2)}`
                            : '--'}
                        </text>
                        <text
                          x={0}
                          y={36}
                          textAnchor="middle"
                          fill="#9E97C8"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          dBm ({channel === 'rx' ? 'OLT Rx' : 'SFP Tx'})
                        </text>
                      </g>
                    </svg>
                  </div>

                  {/* 30-Minute RX & TX Optical Power Sparkline */}
                  <RxPowerSparkline
                    portId={port.id}
                    isUp={port.status === 'Up'}
                    series={rx30mByPortId[port.id] ?? []}
                    fallbackRxDbm={rxDbm ?? fallbackRxByPortId[port.id] ?? null}
                    fallbackTxDbm={txDbm ?? port.txPowerDbm ?? null}
                    minRxThresholdDbm={minRxNormal}
                    minTxThresholdDbm={port.group === 'PON' ? 1.5 : -8.5}
                    compact
                    label="30m RX / TX"
                    isLive={isStreaming}
                  />

                  {/* Footer Cross-Channel & Threshold Summary */}
                  <div className="pt-2 border-t border-[#1D1646] flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9E97C8] w-full">
                    <span>
                      {channel === 'rx'
                        ? `Tx: ${txDbm !== null ? `${txDbm > 0 ? '+' : ''}${txDbm.toFixed(1)}` : '--'} dBm`
                        : `Rx: ${rxDbm !== null ? `${rxDbm.toFixed(1)}` : '--'} dBm`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span>
                        {channel === 'rx'
                          ? `Min ${minRxNormal} dBm`
                          : 'Min +1.5 dBm'}
                      </span>
                      {onDiagnosticsPort && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDiagnosticsPort(port.id);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#18224D] hover:bg-[#233270] text-emerald-200 border border-emerald-500/40 text-[10px] font-sans font-semibold cursor-pointer transition-colors"
                        >
                          <Stethoscope className="w-2.5 h-2.5" />
                          <span>Diagnostics</span>
                        </button>
                      )}
                      {onExpandPort && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExpandPort(port.id);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1F184D] hover:bg-[#2C2366] text-cyan-200 border border-[#3E3394] text-[10px] font-sans font-semibold cursor-pointer transition-colors"
                        >
                          <Maximize2 className="w-2.5 h-2.5" />
                          <span>Expand</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
        };

        if (visibleGauges.length === 0) {
          return (
            <div className="rounded-xl bg-[#0D0926] border border-[#2C2366] p-6 text-center text-xs text-[#9E97C8]">
              {!showUplinkRole && !showAccessRole
                ? 'Both Uplink and Access categories are unchecked. Enable at least one role checkbox to display optical gauges.'
                : 'নির্বাচিত ফিল্টারে কোনো SFP পোর্ট নেই।'}
            </div>
          );
        }

        if (groupByRole) {
          return (
            <div className="space-y-4">
              {showUplinkRole && uplinkGauges.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 border-b border-[#251E58] pb-2">
                    <div className="flex items-center gap-2">
                      <Network className="w-4 h-4 text-cyan-400" />
                      <h3 className="text-xs sm:text-sm font-semibold text-white">
                        Uplink Role Optical Gauges
                      </h3>
                      <span className="text-[11px] font-mono text-cyan-300">
                        {uplinkGauges.length} ports
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#9E97C8]">GE_SFP · XGE</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {uplinkGauges.map(renderGaugeCard)}
                  </div>
                </div>
              )}

              {showAccessRole && accessGauges.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 border-b border-[#251E58] pb-2">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-violet-400" />
                      <h3 className="text-xs sm:text-sm font-semibold text-white">
                        Access Role Optical Gauges (PON)
                      </h3>
                      <span className="text-[11px] font-mono text-violet-300">
                        {accessGauges.length} ports
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#9E97C8]">PON1–PON4</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {accessGauges.map(renderGaugeCard)}
                  </div>
                </div>
              )}
            </div>
          );
        }

        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {visibleGauges.map(renderGaugeCard)}
          </div>
        );
      })()}
    </section>
  );
};
