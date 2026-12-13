import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, ArrowDown, ArrowUp, Download, Network } from 'lucide-react';
import { OnuDevice, PonBandwidthPoint, PonBandwidthSample, VlanEntry } from '../types/olt';
import {
  VlanSeriesMeta,
  VlanTimelineRow,
  buildVlanTraffic60mDataset,
  exportVlanTraffic60mCsv,
} from '../utils/vlanTrafficExport';

interface VlanThroughputLineChartProps {
  ponHistory: PonBandwidthSample[];
  vlans: VlanEntry[];
  onus: OnuDevice[];
  onNotify?: (msg: string) => void;
}

type ThroughputMetric = 'total' | 'down' | 'up';

function getMetricValue(point: PonBandwidthPoint | undefined, metric: ThroughputMetric): number {
  if (!point) return 0;
  if (metric === 'down') return Number(point.downMbps || 0);
  if (metric === 'up') return Number(point.upMbps || 0);
  return Number(point.totalMbps ?? (point.downMbps || 0) + (point.upMbps || 0));
}

export const VlanThroughputLineChart: React.FC<VlanThroughputLineChartProps> = React.memo(({
  ponHistory,
  vlans,
  onus,
  onNotify,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [metric, setMetric] = useState<ThroughputMetric>('total');
  const [hiddenVlanIds, setHiddenVlanIds] = useState<number[]>([]);
  const [hoveredVlanId, setHoveredVlanId] = useState<number | null>(null);
  const [hoveredRow, setHoveredRow] = useState<VlanTimelineRow | null>(null);

  const { timelineRows, vlanSeries, windowStartMs, windowEndMs } = useMemo(
    () => buildVlanTraffic60mDataset(ponHistory, vlans, onus),
    [ponHistory, vlans, onus]
  );

  const visibleSeries = useMemo(
    () => vlanSeries.filter((v) => !hiddenVlanIds.includes(v.id)),
    [vlanSeries, hiddenVlanIds]
  );

  // Per-VLAN 60m aggregate stats (current, avg, peak, DL, UL, share%)
  const vlanSummaries = useMemo(() => {
    const latestRow = timelineRows[timelineRows.length - 1];
    const totalCurrentAll = vlanSeries.reduce(
      (sum, v) => sum + getMetricValue(latestRow?.values[v.id], metric),
      0
    );

    return vlanSeries.map((meta) => {
      let sum = 0;
      let peak = 0;
      let count = 0;
      for (const row of timelineRows) {
        const val = getMetricValue(row.values[meta.id], metric);
        sum += val;
        if (val > peak) peak = val;
        count += 1;
      }
      const latestPt = latestRow?.values[meta.id];
      const currentVal = getMetricValue(latestPt, metric);
      const avgVal = count > 0 ? sum / count : 0;
      const sharePct = totalCurrentAll > 0 ? (currentVal / totalCurrentAll) * 100 : 0;

      return {
        ...meta,
        currentMbps: Number(currentVal.toFixed(2)),
        downMbps: Number((latestPt?.downMbps ?? 0).toFixed(2)),
        upMbps: Number((latestPt?.upMbps ?? 0).toFixed(2)),
        avgMbps: Number(avgVal.toFixed(2)),
        peakMbps: Number(peak.toFixed(2)),
        sharePct: Number(sharePct.toFixed(1)),
      };
    });
  }, [vlanSeries, timelineRows, metric]);

  const totalCurrentTraffic = useMemo(
    () =>
      visibleSeries.reduce((acc, v) => {
        const latestRow = timelineRows[timelineRows.length - 1];
        return acc + getMetricValue(latestRow?.values[v.id], metric);
      }, 0),
    [visibleSeries, timelineRows, metric]
  );

  const toggleVlanVisibility = (vlanId: number) => {
    setHiddenVlanIds((prev) => {
      if (prev.includes(vlanId)) {
        return prev.filter((id) => id !== vlanId);
      }
      // Keep at least one VLAN visible if user toggles off; clicking when all others hidden resets
      if (prev.length >= vlanSeries.length - 1) {
        return [];
      }
      return [...prev, vlanId];
    });
  };

  // Render D3.js multi-line time-series chart
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 920;
    const height = 310;
    const margin = { top: 18, right: 20, bottom: 34, left: 58 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    if (timelineRows.length === 0 || visibleSeries.length === 0) {
      return;
    }

    const defs = svg.append('defs');

    // Subtle area gradient for single/hovered VLAN focus
    visibleSeries.forEach((series) => {
      const grad = defs
        .append('linearGradient')
        .attr('id', `vlan-area-grad-${series.id}`)
        .attr('x1', '0%')
        .attr('y1', '0%')
        .attr('x2', '0%')
        .attr('y2', '100%');
      grad.append('stop').attr('offset', '0%').attr('stop-color', series.color).attr('stop-opacity', 0.24);
      grad.append('stop').attr('offset', '100%').attr('stop-color', series.color).attr('stop-opacity', 0.01);
    });

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const xMin = new Date(windowStartMs);
    const xMax = new Date(Math.max(windowStartMs + 60_000, windowEndMs));

    const xScale = d3.scaleTime().domain([xMin, xMax]).range([0, innerW]);

    let maxY = 10;
    for (const row of timelineRows) {
      for (const s of visibleSeries) {
        const val = getMetricValue(row.values[s.id], metric);
        if (val > maxY) maxY = val;
      }
    }
    const yScale = d3
      .scaleLinear()
      .domain([0, maxY * 1.15])
      .nice(5)
      .range([innerH, 0]);

    // Horizontal dashed gridlines
    const yTicks = yScale.ticks(5);
    g.append('g')
      .attr('class', 'grid-y')
      .selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', '#28205C')
      .attr('stroke-dasharray', '3 3')
      .attr('stroke-width', 1);

    // Left Y axis
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(5)
      .tickSize(0)
      .tickPadding(10)
      .tickFormat((d) => `${Number(d).toFixed(maxY < 20 ? 1 : 0)}`);

    const yAxisGroup = g.append('g').call(yAxis);
    yAxisGroup.select('.domain').remove();
    yAxisGroup
      .selectAll('text')
      .attr('fill', '#9E97C8')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace');

    // Y axis unit label
    g.append('text')
      .attr('x', -margin.left + 8)
      .attr('y', -6)
      .attr('fill', '#9E97C8')
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace')
      .text('Mbps');

    // Bottom Time X axis (last 60m)
    const xAxis = d3
      .axisBottom<Date>(xScale)
      .ticks(7)
      .tickSize(4)
      .tickPadding(8)
      .tickFormat(d3.timeFormat('%H:%M'));

    const xAxisGroup = g
      .append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(xAxis);
    xAxisGroup.select('.domain').attr('stroke', '#2C2366');
    xAxisGroup.selectAll('.tick line').attr('stroke', '#2C2366');
    xAxisGroup
      .selectAll('text')
      .attr('fill', '#9E97C8')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace');

    // Area fill when focusing a single VLAN (either via filter or hover)
    const focusedVlanId =
      hoveredVlanId && visibleSeries.some((s) => s.id === hoveredVlanId)
        ? hoveredVlanId
        : visibleSeries.length === 1
          ? visibleSeries[0].id
          : null;

    if (focusedVlanId !== null) {
      const focusSeries = visibleSeries.find((s) => s.id === focusedVlanId);
      if (focusSeries) {
        const areaGen = d3
          .area<VlanTimelineRow>()
          .x((d) => xScale(new Date(d.ts)))
          .y0(innerH)
          .y1((d) => yScale(getMetricValue(d.values[focusSeries.id], metric)))
          .curve(d3.curveMonotoneX);

        g.append('path')
          .datum(timelineRows)
          .attr('fill', `url(#vlan-area-grad-${focusSeries.id})`)
          .attr('d', areaGen);
      }
    }

    // Draw line curve for each visible VLAN ID
    visibleSeries.forEach((series) => {
      const isFocused = hoveredVlanId === null || hoveredVlanId === series.id;
      const lineGen = d3
        .line<VlanTimelineRow>()
        .x((d) => xScale(new Date(d.ts)))
        .y((d) => yScale(getMetricValue(d.values[series.id], metric)))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(timelineRows)
        .attr('fill', 'none')
        .attr('stroke', series.color)
        .attr('stroke-width', hoveredVlanId === series.id ? 2.75 : isFocused ? 2 : 1.25)
        .attr('stroke-opacity', isFocused ? 0.96 : 0.25)
        .attr('stroke-linejoin', 'round')
        .attr('stroke-linecap', 'round')
        .attr('d', lineGen);

      // End-point marker dot at latest timestamp
      const lastRow = timelineRows[timelineRows.length - 1];
      if (lastRow) {
        g.append('circle')
          .attr('cx', xScale(new Date(lastRow.ts)))
          .attr('cy', yScale(getMetricValue(lastRow.values[series.id], metric)))
          .attr('r', hoveredVlanId === series.id ? 4.5 : 3)
          .attr('fill', series.color)
          .attr('stroke', '#110C2E')
          .attr('stroke-width', 1.5)
          .attr('opacity', isFocused ? 1 : 0.3);
      }
    });

    // Hover crosshair & nearest-point markers
    const hoverGroup = g.append('g').style('display', 'none');

    const crosshairLine = hoverGroup
      .append('line')
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', '#7C72B8')
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3 3');

    const hoverDots = hoverGroup
      .selectAll<SVGCircleElement, VlanSeriesMeta>('circle.hover-dot')
      .data(visibleSeries, (d) => String(d.id))
      .join('circle')
      .attr('class', 'hover-dot')
      .attr('r', 4.5)
      .attr('fill', (d) => d.color)
      .attr('stroke', '#110C2E')
      .attr('stroke-width', 1.75);

    const bisectTs = d3.bisector<VlanTimelineRow, number>((d) => d.ts).left;

    g.append('rect')
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mouseenter', () => {
        hoverGroup.style('display', null);
      })
      .on('mouseleave', () => {
        hoverGroup.style('display', 'none');
        setHoveredRow(null);
      })
      .on('mousemove', (event: MouseEvent) => {
        if (timelineRows.length === 0) return;
        const [mx] = d3.pointer(event);
        const hoveredDate = xScale.invert(Math.max(0, Math.min(innerW, mx))).getTime();
        const idx = bisectTs(timelineRows, hoveredDate, 1);
        const d0 = timelineRows[idx - 1];
        const d1 = timelineRows[idx];
        let nearest = d0;
        if (d0 && d1) {
          nearest = hoveredDate - d0.ts > d1.ts - hoveredDate ? d1 : d0;
        } else if (!d0 && d1) {
          nearest = d1;
        }
        if (!nearest) return;

        const cx = xScale(new Date(nearest.ts));
        hoverGroup.style('display', null);
        crosshairLine.attr('x1', cx).attr('x2', cx);
        hoverDots
          .attr('cx', cx)
          .attr('cy', (s) => yScale(getMetricValue(nearest.values[s.id], metric)))
          .attr('opacity', (s) => (hoveredVlanId === null || hoveredVlanId === s.id ? 1 : 0.35));

        setHoveredRow(nearest);
      });
  }, [timelineRows, visibleSeries, metric, hoveredVlanId, windowStartMs, windowEndMs]);

  const handleExportVlanCsv = () => {
    const result = exportVlanTraffic60mCsv(ponHistory, vlans, onus);
    if (!result.exported) {
      onNotify?.('No 60-minute VLAN traffic samples available yet to export.');
      return;
    }
    onNotify?.(
      `Exported ${result.rowCount} VLAN telemetry samples (${result.vlanCount} VLANs, last 60m) to ${result.filename}`
    );
  };

  const activeInspectRow = hoveredRow ?? timelineRows[timelineRows.length - 1] ?? null;

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Real-Time VLAN Traffic Throughput (Last 60 Minutes · D3.js)
            </h2>
          </div>
          <p className="text-xs text-[#9E97C8] mt-1 font-mono tabular-nums">
            {visibleSeries.length}/{vlanSeries.length} VLANs Active · {timelineRows.length} Samples (60m window) · Live Aggregate:{' '}
            <span className="text-sky-300 font-semibold">{totalCurrentTraffic.toFixed(1)} Mbps</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Metric Mode Switch */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#110C2E] border border-[#28205C]">
            <button
              type="button"
              onClick={() => setMetric('total')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                metric === 'total' ? 'bg-[#2A2166] text-white' : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <Activity className="w-3 h-3 text-sky-400" />
              <span>Total</span>
            </button>
            <button
              type="button"
              onClick={() => setMetric('down')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                metric === 'down' ? 'bg-[#2A2166] text-white' : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <ArrowDown className="w-3 h-3 text-emerald-400" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={() => setMetric('up')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                metric === 'up' ? 'bg-[#2A2166] text-white' : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              <ArrowUp className="w-3 h-3 text-amber-400" />
              <span>Upload</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportVlanCsv}
            disabled={timelineRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1650] hover:bg-[#2A206E] disabled:opacity-50 border border-[#342A73] text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export 60m CSV</span>
          </button>
        </div>
      </div>

      {/* Interactive VLAN Legend & Visibility Filter */}
      {vlanSeries.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHiddenVlanIds([])}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              hiddenVlanIds.length === 0
                ? 'bg-[#2A2166] border-sky-400/50 text-white'
                : 'bg-[#110C2E] border-[#28205C] text-[#9E97C8] hover:text-white'
            }`}
          >
            All VLANs
          </button>
          {vlanSeries.map((v) => {
            const isHidden = hiddenVlanIds.includes(v.id);
            const isHovered = hoveredVlanId === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => toggleVlanVisibility(v.id)}
                onMouseEnter={() => setHoveredVlanId(v.id)}
                onMouseLeave={() => setHoveredVlanId(null)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isHidden
                    ? 'bg-[#110C2E]/60 border-[#241C52] text-[#6D669B] line-through'
                    : isHovered
                      ? 'bg-[#251C5E] border-sky-400/60 text-white'
                      : 'bg-[#110C2E] border-[#28205C] text-slate-200 hover:border-[#3D3285]'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: isHidden ? '#4B4478' : v.color }}
                />
                <span>VLAN {v.id}</span>
                <span className="text-[#9E97C8] font-sans">{v.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* D3 Chart Canvas + Live Point Inspection Bar */}
      {timelineRows.length === 0 || vlanSeries.length === 0 ? (
        <div className="rounded-lg bg-[#110C2E] border border-[#28205C] py-14 px-6 text-center">
          <p className="text-sm font-medium text-slate-200">
            Waiting for per-VLAN traffic telemetry samples
          </p>
          <p className="text-xs text-[#9E97C8] mt-1">
            Live throughput curves appear automatically as ONUs exchange PPPoE/service traffic across configured VLAN IDs.
          </p>
        </div>
      ) : (
        <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 space-y-2.5">
          {/* Live Hover / Latest Timestamp Readout Strip */}
          {activeInspectRow && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-[#16103C] border border-[#28205C] text-xs font-mono tabular-nums">
              <span className="text-[#B5AFDA]">
                {hoveredRow ? 'Sample @' : 'Latest @'}{' '}
                <strong className="text-white">{activeInspectRow.timeLabel}</strong>
              </span>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {visibleSeries.map((s) => {
                  const pt = activeInspectRow.values[s.id];
                  const val = getMetricValue(pt, metric);
                  return (
                    <span key={s.id} className="inline-flex items-center gap-1.5 text-slate-200">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-[#9E97C8]">V{s.id}:</span>
                      <span className="text-white font-semibold">{val.toFixed(1)} Mbps</span>
                      {metric === 'total' && pt && (
                        <span className="text-[10px] text-[#9E97C8]">
                          (↓{pt.downMbps.toFixed(1)} / ↑{pt.upMbps.toFixed(1)})
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Responsive D3 SVG */}
          <div className="w-full overflow-x-auto">
            <svg
              ref={svgRef}
              viewBox="0 0 920 310"
              className="w-full h-auto min-w-[600px] block select-none"
              role="img"
              aria-label="Real-time D3.js line chart of total traffic throughput per VLAN ID over the last 60 minutes"
            />
          </div>
        </div>
      )}

      {/* Per-VLAN 60-Minute Summary Table */}
      {vlanSummaries.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#9E97C8] border-b border-[#28205C]">
                <th className="py-2 pr-3 font-medium">VLAN ID</th>
                <th className="py-2 pr-3 font-medium">Service Name</th>
                <th className="py-2 pr-3 font-medium text-right">ONUs</th>
                <th className="py-2 pr-3 font-medium text-right">Current</th>
                <th className="py-2 pr-3 font-medium text-right">↓ Download</th>
                <th className="py-2 pr-3 font-medium text-right">↑ Upload</th>
                <th className="py-2 pr-3 font-medium text-right">60m Avg</th>
                <th className="py-2 pr-3 font-medium text-right">60m Peak</th>
                <th className="py-2 font-medium text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#221A50] font-mono tabular-nums">
              {vlanSummaries.map((row) => {
                const isHidden = hiddenVlanIds.includes(row.id);
                return (
                  <tr
                    key={row.id}
                    onMouseEnter={() => setHoveredVlanId(row.id)}
                    onMouseLeave={() => setHoveredVlanId(null)}
                    className={`transition-colors ${
                      hoveredVlanId === row.id ? 'bg-[#211955]/70' : 'hover:bg-[#1E164E]/50'
                    } ${isHidden ? 'opacity-45' : ''}`}
                  >
                    <td className="py-2 pr-3">
                      <span className="inline-flex items-center gap-2 font-semibold text-white">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span>VLAN {row.id}</span>
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-sans text-slate-200">
                      {row.name}{' '}
                      <span className="text-[10px] text-[#9E97C8]">· {row.type}</span>
                    </td>
                    <td className="py-2 pr-3 text-right text-[#B5AFDA]">
                      {row.onlineOnus}/{row.totalOnus}
                    </td>
                    <td className="py-2 pr-3 text-right text-sky-300 font-semibold">
                      {row.currentMbps.toFixed(2)} Mbps
                    </td>
                    <td className="py-2 pr-3 text-right text-emerald-300">
                      {row.downMbps.toFixed(2)} Mbps
                    </td>
                    <td className="py-2 pr-3 text-right text-amber-300">
                      {row.upMbps.toFixed(2)} Mbps
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-200">
                      {row.avgMbps.toFixed(2)} Mbps
                    </td>
                    <td className="py-2 pr-3 text-right text-violet-300">
                      {row.peakMbps.toFixed(2)} Mbps
                    </td>
                    <td className="py-2 text-right text-[#B5AFDA]">
                      {row.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});
