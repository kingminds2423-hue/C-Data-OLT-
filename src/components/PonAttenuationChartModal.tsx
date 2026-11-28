import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, AlertTriangle, CheckCircle2, Info, Radio, X } from 'lucide-react';
import { OltPort, OnuDevice, PonThresholdConfig } from '../types/olt';
import { getEffectivePonThreshold } from '../utils/ponThresholds';

interface PonAttenuationChartModalProps {
  onus: OnuDevice[];
  ponPorts?: OltPort[];
  initialPonId?: string;
  thresholds: PonThresholdConfig;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onClose: () => void;
}

interface ChartPoint {
  onu: OnuDevice;
  distanceMeters: number;
  rxDbm: number;
  expectedRxDbm: number;
  excessLossDb: number;
  splitterLossDb: number;
}

function getSplitterLossDb(ratio: string): number {
  if (ratio.includes('64')) return 19.5;
  if (ratio.includes('32')) return 16.8;
  if (ratio.includes('16')) return 13.8;
  if (ratio.includes('8')) return 10.5;
  if (ratio.includes('4')) return 7.2;
  return 4.0;
}

export const PonAttenuationChartModal: React.FC<PonAttenuationChartModalProps> = ({
  onus,
  ponPorts,
  initialPonId,
  thresholds,
  onInspectLine,
  onOpenFiberAudit,
  onClose,
}) => {
  const ponIds = useMemo(() => {
    const fromPorts = ponPorts?.filter((p) => p.group === 'PON').map((p) => p.id) || [];
    if (fromPorts.length > 0) return fromPorts;
    return ['PON1', 'PON2', 'PON3', 'PON4'];
  }, [ponPorts]);

  const defaultPon = useMemo(() => {
    if (initialPonId && initialPonId !== 'All' && ponIds.includes(initialPonId)) {
      return initialPonId;
    }
    let best = ponIds[0] || 'PON1';
    let bestCount = -1;
    for (const id of ponIds) {
      const c = onus.filter((o) => o.ponPortId === id).length;
      if (c > bestCount) {
        bestCount = c;
        best = id;
      }
    }
    return best;
  }, [initialPonId, ponIds, onus]);

  const [selectedPonId, setSelectedPonId] = useState<string>(defaultPon);
  const [selectedSplitter, setSelectedSplitter] = useState<string>('All');
  const [hoveredPoint, setHoveredPoint] = useState<ChartPoint | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const selectedPort = useMemo(
    () => ponPorts?.find((p) => p.id === selectedPonId) || null,
    [ponPorts, selectedPonId]
  );
  const effectiveThreshold = useMemo(
    () => getEffectivePonThreshold(thresholds, selectedPonId),
    [thresholds, selectedPonId]
  );

  const ponOnus = useMemo(
    () => onus.filter((o) => o.ponPortId === selectedPonId),
    [onus, selectedPonId]
  );

  const availableSplitters = useMemo(() => {
    const set = new Set<string>();
    for (const o of ponOnus) set.add(o.splitterRatio || '1:8');
    return Array.from(set).sort();
  }, [ponOnus]);

  const oltTxDbm = selectedPort?.txPowerDbm ?? 4.2;

  const { chartPoints, losOnus } = useMemo(() => {
    const filtered =
      selectedSplitter === 'All'
        ? ponOnus
        : ponOnus.filter((o) => (o.splitterRatio || '1:8') === selectedSplitter);

    const valid: ChartPoint[] = [];
    const missing: OnuDevice[] = [];

    for (const onu of filtered) {
      if (onu.rxPowerDbm === null || !Number.isFinite(onu.rxPowerDbm)) {
        missing.push(onu);
        continue;
      }
      const distanceMeters = Math.max(50, Math.round((onu.distanceKm || 0.3) * 1000));
      const splitterLossDb = getSplitterLossDb(onu.splitterRatio || '1:8');
      const fiberLossDb = (distanceMeters / 1000) * 0.35 + (onu.tjCount || 1) * 0.45;
      const expectedRxDbm = Number((oltTxDbm - splitterLossDb - fiberLossDb).toFixed(2));
      const excessLossDb = Number((expectedRxDbm - onu.rxPowerDbm).toFixed(2));
      valid.push({
        onu,
        distanceMeters,
        rxDbm: onu.rxPowerDbm,
        expectedRxDbm,
        excessLossDb,
        splitterLossDb,
      });
    }

    valid.sort((a, b) => a.distanceMeters - b.distanceMeters);
    return { chartPoints: valid, losOnus: missing };
  }, [ponOnus, selectedSplitter, oltTxDbm]);

  const stats = useMemo(() => {
    if (chartPoints.length === 0) {
      return {
        avgRx: null as number | null,
        minRx: null as number | null,
        maxDistM: 0,
        highAttenuationCount: 0,
        worstPoint: null as ChartPoint | null,
      };
    }
    const avgRx = Number(
      (chartPoints.reduce((s, p) => s + p.rxDbm, 0) / chartPoints.length).toFixed(2)
    );
    const minRx = Math.min(...chartPoints.map((p) => p.rxDbm));
    const maxDistM = Math.max(...chartPoints.map((p) => p.distanceMeters));
    const highAttenuation = chartPoints.filter(
      (p) => p.excessLossDb > 3 || p.rxDbm < effectiveThreshold.minRxDbm
    );
    const worstPoint = [...chartPoints].sort((a, b) => a.rxDbm - b.rxDbm)[0] || null;
    return {
      avgRx,
      minRx,
      maxDistM,
      highAttenuationCount: highAttenuation.length,
      worstPoint,
    };
  }, [chartPoints, effectiveThreshold.minRxDbm]);

  // Render D3.js Line & Scatter Chart: Rx Power (dBm) vs Distance (m)
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 820;
    const height = 340;
    const margin = { top: 24, right: 28, bottom: 48, left: 60 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    if (chartPoints.length === 0) {
      svg
        .append('text')
        .attr('x', width / 2)
        .attr('y', height / 2)
        .attr('text-anchor', 'middle')
        .attr('fill', '#9E97C8')
        .style('font-size', '13px')
        .text(`No active Rx power readings available on ${selectedPonId}.`);
      return;
    }

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const maxDist = Math.max(1000, d3.max(chartPoints, (d) => d.distanceMeters) || 3000);
    const minDist = Math.max(0, (d3.min(chartPoints, (d) => d.distanceMeters) || 0) - 100);
    const minRxDomain = Math.min(
      -34,
      effectiveThreshold.minRxDbm - 4,
      (d3.min(chartPoints, (d) => d.rxDbm) ?? -28) - 2
    );
    const maxRxDomain = Math.max(
      -6,
      effectiveThreshold.maxRxDbm + 2,
      (d3.max(chartPoints, (d) => d.rxDbm) ?? -14) + 2
    );

    const xScale = d3
      .scaleLinear()
      .domain([minDist, Math.ceil(maxDist / 250) * 250])
      .range([0, innerW]);

    const yScale = d3.scaleLinear().domain([minRxDomain, maxRxDomain]).range([innerH, 0]);

    // Gridlines
    g.append('g')
      .attr('class', 'grid-y')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(7)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .call((sel) =>
        sel.selectAll('line').attr('stroke', '#2B2261').attr('stroke-dasharray', '3,3')
      );

    g.append('g')
      .attr('class', 'grid-x')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(xScale)
          .ticks(8)
          .tickSize(-innerH)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .call((sel) =>
        sel.selectAll('line').attr('stroke', '#221A50').attr('stroke-dasharray', '2,4')
      );

    // Threshold zone shading (below minRxDbm)
    const minThreshY = yScale(effectiveThreshold.minRxDbm);
    if (minThreshY < innerH) {
      g.append('rect')
        .attr('x', 0)
        .attr('y', Math.max(0, minThreshY))
        .attr('width', innerW)
        .attr('height', Math.max(0, innerH - Math.max(0, minThreshY)))
        .attr('fill', 'rgba(244, 63, 94, 0.08)');

      g.append('line')
        .attr('x1', 0)
        .attr('x2', innerW)
        .attr('y1', minThreshY)
        .attr('y2', minThreshY)
        .attr('stroke', '#FB7185')
        .attr('stroke-width', 1.4)
        .attr('stroke-dasharray', '6,4');

      g.append('text')
        .attr('x', innerW - 6)
        .attr('y', minThreshY - 6)
        .attr('text-anchor', 'end')
        .attr('fill', '#FDA4AF')
        .style('font-size', '10px')
        .style('font-family', 'JetBrains Mono, monospace')
        .text(`Min Rx Limit (${effectiveThreshold.minRxDbm} dBm)`);
    }

    // Theoretical reference curve based on dominant splitter ratio on this PON
    const dominantSplitterLoss =
      selectedSplitter !== 'All'
        ? getSplitterLossDb(selectedSplitter)
        : d3.median(chartPoints, (d) => d.splitterLossDb) || 10.5;
    const theoreticalData = d3
      .range(minDist, Math.ceil(maxDist / 250) * 250 + 1, Math.max(100, Math.round(maxDist / 20)))
      .map((distM) => ({
        distM,
        rx: oltTxDbm - dominantSplitterLoss - (distM / 1000) * 0.35 - 0.8,
      }));

    const theoreticalLine = d3
      .line<{ distM: number; rx: number }>()
      .x((d) => xScale(d.distM))
      .y((d) => yScale(d.rx));

    g.append('path')
      .datum(theoreticalData)
      .attr('fill', 'none')
      .attr('stroke', '#38BDF8')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '5,4')
      .attr('opacity', 0.75)
      .attr('d', theoreticalLine);

    // Main D3 Line connecting ONUs ordered by Distance
    const lineGen = d3
      .line<ChartPoint>()
      .x((d) => xScale(d.distanceMeters))
      .y((d) => yScale(d.rxDbm))
      .curve(d3.curveMonotoneX);

    g.append('path')
      .datum(chartPoints)
      .attr('fill', 'none')
      .attr('stroke', '#A78BFA')
      .attr('stroke-width', 2.4)
      .attr('d', lineGen);

    // Area subtle gradient under Rx line
    const areaGen = d3
      .area<ChartPoint>()
      .x((d) => xScale(d.distanceMeters))
      .y0(innerH)
      .y1((d) => yScale(d.rxDbm))
      .curve(d3.curveMonotoneX);

    const defs = svg.append('defs');
    const grad = defs
      .append('linearGradient')
      .attr('id', 'pon-rx-area-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    grad.append('stop').attr('offset', '0%').attr('stop-color', '#8B5CF6').attr('stop-opacity', 0.28);
    grad.append('stop').attr('offset', '100%').attr('stop-color', '#8B5CF6').attr('stop-opacity', 0.01);

    g.append('path').datum(chartPoints).attr('fill', 'url(#pon-rx-area-grad)').attr('d', areaGen);

    // Scatter Dots per ONU
    g.selectAll('circle.onu-node')
      .data(chartPoints)
      .enter()
      .append('circle')
      .attr('class', 'onu-node')
      .attr('cx', (d) => xScale(d.distanceMeters))
      .attr('cy', (d) => yScale(d.rxDbm))
      .attr('r', (d) => (d.rxDbm < effectiveThreshold.minRxDbm || d.excessLossDb > 3 ? 6 : 4.5))
      .attr('fill', (d) =>
        d.rxDbm < effectiveThreshold.minRxDbm
          ? '#F43F5E'
          : d.excessLossDb > 3 || d.rxDbm < effectiveThreshold.minRxDbm + 2
          ? '#FBBF24'
          : '#34D399'
      )
      .attr('stroke', '#0D0A2A')
      .attr('stroke-width', 1.6)
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => setHoveredPoint(d))
      .on('click', (_event, d) => setHoveredPoint(d));

    // Axes
    const xAxis = d3
      .axisBottom(xScale)
      .ticks(8)
      .tickFormat((d) => `${Number(d)}m`);
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(7)
      .tickFormat((d) => `${Number(d)} dBm`);

    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(xAxis)
      .call((sel) => sel.select('.domain').attr('stroke', '#3C327D'))
      .call((sel) => sel.selectAll('line').attr('stroke', '#3C327D'))
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', '#B5AFDA')
          .style('font-size', '10.5px')
          .style('font-family', 'JetBrains Mono, monospace')
      );

    g.append('g')
      .call(yAxis)
      .call((sel) => sel.select('.domain').attr('stroke', '#3C327D'))
      .call((sel) => sel.selectAll('line').attr('stroke', '#3C327D'))
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', '#B5AFDA')
          .style('font-size', '10.5px')
          .style('font-family', 'JetBrains Mono, monospace')
      );

    // Axis titles
    g.append('text')
      .attr('x', innerW / 2)
      .attr('y', innerH + 38)
      .attr('text-anchor', 'middle')
      .attr('fill', '#9E97C8')
      .style('font-size', '11px')
      .text('Optical Cable Distance (meters)');

    g.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('x', -innerH / 2)
      .attr('y', -46)
      .attr('text-anchor', 'middle')
      .attr('fill', '#9E97C8')
      .style('font-size', '11px')
      .text('ONU Rx Power (dBm)');
  }, [chartPoints, effectiveThreshold, oltTxDbm, selectedPonId, selectedSplitter]);

  const activePoint = hoveredPoint || stats.worstPoint || chartPoints[0] || null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm sm:text-base font-semibold text-white">
                PON Splitter Attenuation Chart — Rx Power vs Distance (D3.js)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              একই PON পোর্টের সকল ONU-র দূরত্ব অনুযায়ী Rx Power ও স্প্লিটার লস (Splitter Attenuation Pattern) বিশ্লেষণ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* PON Selector + Splitter Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {ponIds.map((id) => {
                const count = onus.filter((o) => o.ponPortId === id).length;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSelectedPonId(id);
                      setHoveredPoint(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-mono font-semibold border transition-colors cursor-pointer ${
                      selectedPonId === id
                        ? 'bg-violet-600/35 border-violet-400 text-white'
                        : 'bg-[#110C2E] border-[#2C2366] text-[#A69FD1] hover:text-white'
                    }`}
                  >
                    {id} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[#9E97C8]">Splitter Ratio:</label>
              <select
                value={selectedSplitter}
                onChange={(e) => {
                  setSelectedSplitter(e.target.value);
                  setHoveredPoint(null);
                }}
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-cyan-200"
              >
                <option value="All">All Splitters ({ponOnus.length})</option>
                {availableSplitters.map((sp) => (
                  <option key={sp} value={sp}>
                    Splitter {sp}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Summary Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[11px] font-sans text-[#9E97C8]">Measured ONUs / LOS</div>
              <div className="text-base font-bold text-white mt-0.5">
                {chartPoints.length}{' '}
                <span className="text-xs font-normal text-rose-400">
                  / {losOnus.length} No-Signal
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[11px] font-sans text-[#9E97C8]">Avg / Min Rx Power</div>
              <div className="text-base font-bold text-emerald-300 mt-0.5">
                {stats.avgRx !== null ? `${stats.avgRx.toFixed(2)} dBm` : '--'}{' '}
                <span className="text-xs font-normal text-amber-300">
                  ({stats.minRx !== null ? stats.minRx.toFixed(1) : '--'})
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[11px] font-sans text-[#9E97C8]">Max Fiber Span</div>
              <div className="text-base font-bold text-cyan-300 mt-0.5">
                {stats.maxDistM.toLocaleString()} m{' '}
                <span className="text-xs font-normal text-[#9E97C8]">
                  ({(stats.maxDistM / 1000).toFixed(2)} km)
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[11px] font-sans text-[#9E97C8]">Attenuation Anomalies</div>
              <div
                className={`text-base font-bold mt-0.5 ${
                  stats.highAttenuationCount > 0 ? 'text-rose-400' : 'text-emerald-300'
                }`}
              >
                {stats.highAttenuationCount} ONUs
              </div>
            </div>
          </div>

          {/* D3 Chart Container */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-4 text-[#B5AFDA]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-violet-400 inline-block" />
                  <span>Actual Rx Trend</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t border-dashed border-sky-400 inline-block" />
                  <span>Expected Fiber+Splitter Curve (OLT Tx {oltTxDbm.toFixed(1)} dBm)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                  <span>Optimal</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                  <span>Excess Loss (&gt;3 dB)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                  <span>Below Threshold ({effectiveThreshold.minRxDbm} dBm)</span>
                </span>
              </div>
              <span className="text-[#8D85BA]">Hover or click any point to inspect ONU</span>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                ref={svgRef}
                viewBox="0 0 820 340"
                className="w-full min-w-[620px] h-[300px] sm:h-[340px]"
                role="img"
                aria-label={`D3.js Rx Power vs Distance chart for ${selectedPonId}`}
              />
            </div>
          </div>

          {/* Focused ONU Diagnostic Strip */}
          {activePoint && (
            <div className="rounded-xl bg-[#110C2E] border border-cyan-500/35 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Radio className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="font-semibold text-white">
                    {activePoint.onu.ponPortId}/ONU {activePoint.onu.onuIndex} ·{' '}
                    {activePoint.onu.name}
                  </span>
                  <span className="font-mono text-cyan-300">{activePoint.onu.mac}</span>
                </div>
                <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums text-[#C4BEE8]">
                  <span>
                    Distance: <strong className="text-white">{activePoint.distanceMeters} m</strong>
                  </span>
                  <span>
                    Actual Rx:{' '}
                    <strong
                      className={
                        activePoint.rxDbm < effectiveThreshold.minRxDbm
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }
                    >
                      {activePoint.rxDbm.toFixed(2)} dBm
                    </strong>
                  </span>
                  <span>
                    Expected Rx:{' '}
                    <strong className="text-sky-300">{activePoint.expectedRxDbm.toFixed(2)} dBm</strong>
                  </span>
                  <span>
                    Excess Attenuation:{' '}
                    <strong
                      className={
                        activePoint.excessLossDb > 3 ? 'text-amber-300' : 'text-emerald-300'
                      }
                    >
                      {activePoint.excessLossDb > 0
                        ? `+${activePoint.excessLossDb.toFixed(2)} dB loss`
                        : `${activePoint.excessLossDb.toFixed(2)} dB`}
                    </strong>
                  </span>
                  <span>
                    Splitter: <strong className="text-white">{activePoint.onu.splitterRatio}</strong> (
                    {activePoint.onu.tjCount} TJ)
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onInspectLine && (
                  <button
                    type="button"
                    onClick={() => {
                      onInspectLine(activePoint.onu);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                  >
                    Line Faults
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onOpenFiberAudit(activePoint.onu.id);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 font-semibold cursor-pointer"
                >
                  Fiber Audit
                </button>
              </div>
            </div>
          )}

          {/* Splitter Pattern & Excess Loss List */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                {stats.highAttenuationCount > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                )}
                <span>
                  Splitter Attenuation Pattern Summary ({selectedPonId})
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#9E97C8]">
                <Info className="w-3.5 h-3.5 text-cyan-400" />
                <span>High Δ dB at short distance indicates dirty/bent splice or faulty splitter port</span>
              </span>
            </div>

            {chartPoints.filter((p) => p.excessLossDb > 2.5 || p.rxDbm < effectiveThreshold.minRxDbm)
              .length === 0 ? (
              <div className="text-emerald-300 py-1">
                {selectedPonId}-এর সকল অনলাইনে থাকা ONU-র Rx পাওয়ার দূরত্ব অনুযায়ী স্বাভাবিক স্প্লিটার লস কার্ভের মধ্যে রয়েছে।
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                {chartPoints
                  .filter((p) => p.excessLossDb > 2.5 || p.rxDbm < effectiveThreshold.minRxDbm)
                  .sort((a, b) => b.excessLossDb - a.excessLossDb)
                  .map((p) => (
                    <button
                      key={p.onu.id}
                      type="button"
                      onClick={() => setHoveredPoint(p)}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#181242] border border-amber-500/30 hover:border-cyan-400/50 px-3 py-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">
                          ONU {p.onu.onuIndex} · {p.onu.name}
                        </div>
                        <div className="text-[10.5px] font-mono text-[#9E97C8]">
                          {p.distanceMeters}m · Splitter {p.onu.splitterRatio} · {p.onu.tjCount} TJ
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div
                          className={
                            p.rxDbm < effectiveThreshold.minRxDbm
                              ? 'text-rose-400 font-semibold'
                              : 'text-amber-300 font-semibold'
                          }
                        >
                          {p.rxDbm.toFixed(2)} dBm
                        </div>
                        <div className="text-[10px] text-amber-200">
                          Δ +{p.excessLossDb.toFixed(1)} dB
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
