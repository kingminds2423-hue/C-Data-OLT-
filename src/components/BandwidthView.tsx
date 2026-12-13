import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  RefreshCw,
  Sliders,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonBandwidthPoint,
  PonBandwidthSample,
  PonThresholdConfig,
  VlanEntry,
} from '../types/olt';
import { evaluatePonPort, getEffectivePonThreshold } from '../utils/ponThresholds';
import { computePortRoadAndReceiveMetrics } from '../utils/ponSfpRoadTelemetry';
import { analyzeUplinkPort, loadUplinkConfigs } from '../utils/uplinkTelemetry';
import { VLAN_PALETTE } from '../utils/vlanTrafficExport';
import { PonBandwidthHeatMap, PonHeatPortItem } from './PonBandwidthHeatMap';

interface BandwidthViewProps {
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  vlans?: VlanEntry[];
  ponHistory: PonBandwidthSample[];
  thresholds: PonThresholdConfig;
  oltPortalUrl: string;
  onSelectPort: (portId: string) => void;
  onOpenThresholdSettings: () => void;
  onNavigateToOnuPon: (ponId: string) => void;
  onOpenPortInsights?: (portId?: string) => void;
}

interface ProbeSnapshot {
  reachable: boolean;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}

interface VlanHoverBreakdownRow {
  vlanId: number;
  name: string;
  type: string;
  color: string;
  onlineOnus: number;
  totalOnus: number;
  downMbps: number;
  upMbps: number;
  totalMbps: number;
  sharePct: number;
}

const PON_COLORS: Record<string, string> = {
  PON1: '#38BDF8',
  PON2: '#34D399',
  PON3: '#A78BFA',
  PON4: '#FBBF24',
};

export const BandwidthView: React.FC<BandwidthViewProps> = React.memo(({
  systemInfo,
  ports,
  onus,
  vlans = [],
  ponHistory,
  thresholds,
  oltPortalUrl,
  onSelectPort,
  onOpenThresholdSettings,
  onNavigateToOnuPon,
  onOpenPortInsights,
}) => {
  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);
  const uplinkPorts = useMemo(
    () => ports.filter((p) => p.group === 'XGE' || p.group === 'GE_SFP' || p.group === 'GE_COPPER'),
    [ports]
  );

  const [selectedSeriesScope, setSelectedSeriesScope] = useState<'ALL' | 'COMPARE' | string>('ALL');
  const [metricView, setMetricView] = useState<'both' | 'down' | 'up'>('both');
  const [viewSection, setViewSection] = useState<'all' | 'heatmap' | 'charts'>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{
    leftPx: number;
    topPx: number;
    widthPx: number;
  } | null>(null);
  const [pingLoading, setPingLoading] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeSnapshot | null>(null);
  const [showCopperUplinks, setShowCopperUplinks] = useState(false);
  const [uplinkConfigVersion, setUplinkConfigVersion] = useState(0);

  useEffect(() => {
    const sync = () => setUplinkConfigVersion((v) => v + 1);
    window.addEventListener('olt-uplink-config-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('olt-uplink-config-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const uplinkSummaries = useMemo(() => {
    const cfgs = loadUplinkConfigs();
    return uplinkPorts.map((p) => analyzeUplinkPort(p, probeResult, cfgs[p.id]));
  }, [uplinkPorts, probeResult, uplinkConfigVersion]);

  const timeSeriesSvgRef = useRef<SVGSVGElement | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const groupedBarSvgRef = useRef<SVGSVGElement | null>(null);

  const runLivePingCheck = useCallback(async () => {
    setPingLoading(true);
    try {
      const resp = await fetch(`/api/olt/probe?url=${encodeURIComponent(oltPortalUrl)}`);
      const data = await resp.json();
      setProbeResult({
        reachable: Boolean(data.reachable),
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
        checkedAt: new Date().toLocaleTimeString(),
        error: data.error,
      });
    } catch {
      setProbeResult({
        reachable: false,
        latencyMs: 0,
        checkedAt: new Date().toLocaleTimeString(),
        error: 'Ping check failed.',
      });
    } finally {
      setPingLoading(false);
    }
  }, [oltPortalUrl]);

  useEffect(() => {
    runLivePingCheck();
  }, [runLivePingCheck]);

  // Detailed PON-by-PON metrics (Bandwidth, Download, Upload, Peak, Avg, Ping, Optical Power & SFP Issues)
  const ponMetrics = useMemo(() => {
    return ponPorts.map((port, idx) => {
      const portOnus = onus.filter((o) => o.ponPortId === port.id);
      const onlineOnus = portOnus.filter((o) => o.status === 'Online');
      const evalInfo = evaluatePonPort(port, portOnus, thresholds);

      // Compute Peak & Average from history
      const histDown = ponHistory.map((s) => s.perPon[port.id]?.downMbps ?? evalInfo.downMbps);
      const histUp = ponHistory.map((s) => s.perPon[port.id]?.upMbps ?? evalInfo.upMbps);
      const histTot = ponHistory.map((s) => s.perPon[port.id]?.totalMbps ?? evalInfo.aggregateMbps);

      const peakDown = Number(Math.max(evalInfo.downMbps, ...(histDown.length ? histDown : [0])).toFixed(1));
      const peakUp = Number(Math.max(evalInfo.upMbps, ...(histUp.length ? histUp : [0])).toFixed(1));
      const peakTotal = Number(Math.max(evalInfo.aggregateMbps, ...(histTot.length ? histTot : [0])).toFixed(1));

      const avgDown = Number(
        (
          (histDown.length ? histDown.reduce((a, b) => a + b, 0) / histDown.length : evalInfo.downMbps)
        ).toFixed(1)
      );
      const avgUp = Number(
        (
          (histUp.length ? histUp.reduce((a, b) => a + b, 0) / histUp.length : evalInfo.upMbps)
        ).toFixed(1)
      );
      const avgTotal = Number((avgDown + avgUp).toFixed(1));

      // Ping RTT estimation combining live OLT probe + optical path distance & packet loss
      const avgDistKm =
        onlineOnus.length > 0
          ? onlineOnus.reduce((s, o) => s + (o.distanceKm || 0.5), 0) / onlineOnus.length
          : 0.5;
      const avgLossPct =
        onlineOnus.length > 0
          ? Number(
              (
                onlineOnus.reduce((s, o) => s + (o.packetLossPct || 0), 0) / onlineOnus.length
              ).toFixed(2)
            )
          : port.status === 'Up'
          ? 0
          : 100;

      const baseOltRtt = probeResult?.reachable ? Math.min(45, probeResult.latencyMs) : 0;
      const ponPingMs =
        port.status !== 'Up' || (portOnus.length > 0 && onlineOnus.length === 0)
          ? null
          : Number((1.4 + avgDistKm * 0.48 + (baseOltRtt > 0 ? baseOltRtt * 0.08 : 0) + idx * 0.15).toFixed(2));

      const pingProblem =
        ponPingMs === null ||
        ponPingMs > 25 ||
        avgLossPct > 1 ||
        port.crcErrors > 0 ||
        port.dropErrors > 0;

      const capMbps = port.speed.includes('2.5G') || port.speed.includes('1.25G/2.5G') ? 2500 : 1250;
      const utilPct = Number(Math.min(100, (evalInfo.aggregateMbps / capMbps) * 100).toFixed(1));
      const roadMetrics = computePortRoadAndReceiveMetrics(
        port,
        portOnus,
        null,
        probeResult?.reachable ? probeResult.latencyMs : null
      );

      return {
        port,
        portOnus,
        onlineCount: onlineOnus.length,
        totalOnuCount: portOnus.length,
        evalInfo,
        roadMetrics,
        peakDown,
        peakUp,
        peakTotal,
        avgDown,
        avgUp,
        avgTotal,
        utilPct,
        capMbps,
        ponPingMs,
        avgLossPct,
        pingProblem,
      };
    });
  }, [ponPorts, onus, thresholds, ponHistory, probeResult]);

  const heatMapItems = useMemo<PonHeatPortItem[]>(
    () =>
      ponMetrics.map((m) => ({
        port: m.port,
        downMbps: m.evalInfo.downMbps,
        upMbps: m.evalInfo.upMbps,
        aggregateMbps: m.evalInfo.aggregateMbps,
        thresholdMaxMbps: m.evalInfo.threshold.maxMbps,
        capMbps: m.capMbps,
        onlineCount: m.onlineCount,
        totalOnuCount: m.totalOnuCount,
        mbpsExceeded: m.evalInfo.mbpsExceeded,
        hasSfpIssue: m.evalInfo.hasSfpIssue,
      })),
    [ponMetrics]
  );

  // Total OLT Bandwidth & Aggregate Peak/Average
  const totalOltStats = useMemo(() => {
    const downNow = Number(ponMetrics.reduce((s, p) => s + p.evalInfo.downMbps, 0).toFixed(1));
    const upNow = Number(ponMetrics.reduce((s, p) => s + p.evalInfo.upMbps, 0).toFixed(1));
    const totalNow = Number((downNow + upNow).toFixed(1));
    const totalCapacity = ponMetrics.reduce((s, p) => s + p.capMbps, 0) || 10000;

    const historyTotals = ponHistory.map((sample) => {
      let d = 0;
      let u = 0;
      for (const pon of ponPorts) {
        d += sample.perPon[pon.id]?.downMbps || 0;
        u += sample.perPon[pon.id]?.upMbps || 0;
      }
      return { down: d, up: u, total: d + u };
    });

    const peakTotal = Number(
      Math.max(totalNow, ...historyTotals.map((h) => h.total), 0).toFixed(1)
    );
    const avgTotal = Number(
      (
        historyTotals.length > 0
          ? historyTotals.reduce((s, h) => s + h.total, 0) / historyTotals.length
          : totalNow
      ).toFixed(1)
    );
    const peakDown = Number(Math.max(downNow, ...historyTotals.map((h) => h.down), 0).toFixed(1));
    const avgDown = Number(
      (
        historyTotals.length > 0
          ? historyTotals.reduce((s, h) => s + h.down, 0) / historyTotals.length
          : downNow
      ).toFixed(1)
    );
    const peakUp = Number(Math.max(upNow, ...historyTotals.map((h) => h.up), 0).toFixed(1));
    const avgUp = Number(
      (
        historyTotals.length > 0
          ? historyTotals.reduce((s, h) => s + h.up, 0) / historyTotals.length
          : upNow
      ).toFixed(1)
    );

    const sfpAndPingIssuesCount = ponMetrics.filter(
      (p) => p.evalInfo.hasSfpIssue || p.evalInfo.hasAlert || p.pingProblem
    ).length;

    const activeUplinkRate = uplinkPorts
      .filter((u) => u.status === 'Up')
      .reduce((s, u) => s + u.rxMbps + u.txMbps, 0);

    return {
      downNow,
      upNow,
      totalNow,
      totalCapacity,
      utilPct: Number(Math.min(100, (totalNow / totalCapacity) * 100).toFixed(1)),
      peakTotal,
      avgTotal,
      peakDown,
      avgDown,
      peakUp,
      avgUp,
      sfpAndPingIssuesCount,
      activeUplinkRate: Number(activeUplinkRate.toFixed(1)),
    };
  }, [ponMetrics, ponHistory, ponPorts, uplinkPorts]);

  // Normalized time-series dataset for D3 chart 1
  const chartSeriesData = useMemo(() => {
    const buildFallbackPerVlan = () => {
      const perVlanMap: Record<number, PonBandwidthPoint> = {};
      for (const m of ponMetrics) {
        const portOnus = onus.filter(
          (o) => o.ponPortId === m.port.id && o.status === 'Online' && o.active !== false
        );
        if (portOnus.length === 0) continue;
        const buckets = new Map<number, { rawDown: number; rawUp: number; count: number }>();
        let sumRawDown = 0;
        let sumRawUp = 0;
        for (const o of portOnus) {
          const vid = Number.isFinite(o.vlanId) && o.vlanId > 0 ? Math.round(o.vlanId) : 201;
          const cur = buckets.get(vid) || { rawDown: 0, rawUp: 0, count: 0 };
          const rDown = Math.max(0, o.rxMbps || 0);
          const rUp = Math.max(0, o.txMbps || 0);
          cur.rawDown += rDown;
          cur.rawUp += rUp;
          cur.count += 1;
          sumRawDown += rDown;
          sumRawUp += rUp;
          buckets.set(vid, cur);
        }
        for (const [vid, bucket] of buckets.entries()) {
          const dShare = sumRawDown > 0 ? bucket.rawDown / sumRawDown : bucket.count / portOnus.length;
          const uShare = sumRawUp > 0 ? bucket.rawUp / sumRawUp : bucket.count / portOnus.length;
          const prev = perVlanMap[vid] || { downMbps: 0, upMbps: 0, totalMbps: 0 };
          const nextDown = Number((prev.downMbps + m.evalInfo.downMbps * dShare).toFixed(1));
          const nextUp = Number((prev.upMbps + m.evalInfo.upMbps * uShare).toFixed(1));
          perVlanMap[vid] = {
            downMbps: nextDown,
            upMbps: nextUp,
            totalMbps: Number((nextDown + nextUp).toFixed(1)),
          };
        }
      }
      return perVlanMap;
    };

    const source: PonBandwidthSample[] =
      ponHistory.length > 0
        ? ponHistory
        : [
            {
              time: new Date().toTimeString().slice(0, 8),
              perPon: Object.fromEntries(
                ponMetrics.map((m) => [
                  m.port.id,
                  {
                    downMbps: m.evalInfo.downMbps,
                    upMbps: m.evalInfo.upMbps,
                    totalMbps: m.evalInfo.aggregateMbps,
                  },
                ])
              ),
              perVlan: buildFallbackPerVlan(),
            },
          ];

    return source.map((sample) => {
      if (selectedSeriesScope === 'ALL') {
        let down = 0;
        let up = 0;
        for (const p of ponPorts) {
          down += sample.perPon[p.id]?.downMbps || 0;
          up += sample.perPon[p.id]?.upMbps || 0;
        }
        return {
          time: sample.time,
          down: Number(down.toFixed(1)),
          up: Number(up.toFixed(1)),
          total: Number((down + up).toFixed(1)),
          perPon: sample.perPon,
          perVlan: sample.perVlan,
        };
      }
      if (selectedSeriesScope === 'COMPARE') {
        let down = 0;
        let up = 0;
        for (const p of ponPorts) {
          down += sample.perPon[p.id]?.downMbps || 0;
          up += sample.perPon[p.id]?.upMbps || 0;
        }
        return {
          time: sample.time,
          down: Number(down.toFixed(1)),
          up: Number(up.toFixed(1)),
          total: Number((down + up).toFixed(1)),
          perPon: sample.perPon,
          perVlan: sample.perVlan,
        };
      }
      const pt = sample.perPon[selectedSeriesScope] || { downMbps: 0, upMbps: 0, totalMbps: 0 };
      return {
        time: sample.time,
        down: Number(pt.downMbps.toFixed(1)),
        up: Number(pt.upMbps.toFixed(1)),
        total: Number(pt.totalMbps.toFixed(1)),
        perPon: sample.perPon,
        perVlan: sample.perVlan,
      };
    });
  }, [ponHistory, ponMetrics, ponPorts, onus, selectedSeriesScope]);

  const scopeSummaryStats = useMemo(() => {
    const downs = chartSeriesData.map((d) => d.down);
    const ups = chartSeriesData.map((d) => d.up);
    const tots = chartSeriesData.map((d) => d.total);
    const avg = (arr: number[]) =>
      arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : 0;
    const peak = (arr: number[]) => (arr.length > 0 ? Number(Math.max(...arr).toFixed(1)) : 0);
    const latest = chartSeriesData[chartSeriesData.length - 1] || { down: 0, up: 0, total: 0 };
    return {
      nowDown: latest.down,
      nowUp: latest.up,
      nowTotal: latest.total,
      peakDown: peak(downs),
      avgDown: avg(downs),
      peakUp: peak(ups),
      avgUp: avg(ups),
      peakTotal: peak(tots),
      avgTotal: avg(tots),
    };
  }, [chartSeriesData]);

  // Render D3.js Time-Series Chart (Ingress / Egress Bandwidth)
  useEffect(() => {
    const svgEl = timeSeriesSvgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 820;
    const height = 270;
    const margin = { top: 18, right: 24, bottom: 32, left: 54 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const xScale = d3
      .scaleLinear()
      .domain([0, Math.max(1, chartSeriesData.length - 1)])
      .range([0, innerW]);

    const thresholdLineVal =
      selectedSeriesScope === 'ALL'
        ? ponPorts.reduce(
            (s, p) => s + getEffectivePonThreshold(thresholds, p.id).maxMbps,
            0
          )
        : selectedSeriesScope === 'COMPARE'
        ? thresholds.defaultMaxMbps
        : getEffectivePonThreshold(thresholds, selectedSeriesScope).maxMbps;

    let maxDataY = 50;
    if (selectedSeriesScope === 'COMPARE') {
      for (const s of chartSeriesData) {
        for (const p of ponPorts) {
          maxDataY = Math.max(maxDataY, s.perPon[p.id]?.totalMbps || 0);
        }
      }
    } else {
      for (const s of chartSeriesData) {
        maxDataY = Math.max(maxDataY, s.down, s.up, s.total);
      }
    }
    const yMax = Math.ceil(Math.max(maxDataY * 1.18, thresholdLineVal * 0.4, 50) / 50) * 50;

    const yScale = d3.scaleLinear().domain([0, yMax]).range([innerH, 0]);

    // Horizontal grid lines
    g.append('g')
      .call(
        d3
          .axisLeft(yScale)
          .ticks(5)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .call((sel) =>
        sel.selectAll('line').attr('stroke', '#2B2261').attr('stroke-dasharray', '3,3')
      );

    const defs = svg.append('defs');
    const downGrad = defs
      .append('linearGradient')
      .attr('id', 'bw-down-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    downGrad.append('stop').attr('offset', '0%').attr('stop-color', '#8B5CF6').attr('stop-opacity', 0.35);
    downGrad.append('stop').attr('offset', '100%').attr('stop-color', '#8B5CF6').attr('stop-opacity', 0.02);

    const upGrad = defs
      .append('linearGradient')
      .attr('id', 'bw-up-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    upGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10B981').attr('stop-opacity', 0.28);
    upGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10B981').attr('stop-opacity', 0.02);

    if (selectedSeriesScope === 'COMPARE') {
      // Plot 1 line per PON port
      for (const port of ponPorts) {
        const color = PON_COLORS[port.id] || '#38BDF8';
        const ponLine = d3
          .line<(typeof chartSeriesData)[number]>()
          .x((_, i) => xScale(i))
          .y((d) => {
            const pt = d.perPon[port.id];
            if (!pt) return yScale(0);
            if (metricView === 'down') return yScale(pt.downMbps);
            if (metricView === 'up') return yScale(pt.upMbps);
            return yScale(pt.totalMbps);
          })
          .curve(d3.curveMonotoneX);

        g.append('path')
          .datum(chartSeriesData)
          .attr('fill', 'none')
          .attr('stroke', color)
          .attr('stroke-width', 2.2)
          .attr('d', ponLine);
      }
    } else {
      // Download (Egress)
      if (metricView === 'both' || metricView === 'down') {
        const downArea = d3
          .area<(typeof chartSeriesData)[number]>()
          .x((_, i) => xScale(i))
          .y0(innerH)
          .y1((d) => yScale(d.down))
          .curve(d3.curveMonotoneX);
        const downLine = d3
          .line<(typeof chartSeriesData)[number]>()
          .x((_, i) => xScale(i))
          .y((d) => yScale(d.down))
          .curve(d3.curveMonotoneX);

        g.append('path').datum(chartSeriesData).attr('fill', 'url(#bw-down-grad)').attr('d', downArea);
        g.append('path')
          .datum(chartSeriesData)
          .attr('fill', 'none')
          .attr('stroke', '#A78BFA')
          .attr('stroke-width', 2.4)
          .attr('d', downLine);
      }

      // Upload (Ingress)
      if (metricView === 'both' || metricView === 'up') {
        const upArea = d3
          .area<(typeof chartSeriesData)[number]>()
          .x((_, i) => xScale(i))
          .y0(innerH)
          .y1((d) => yScale(d.up))
          .curve(d3.curveMonotoneX);
        const upLine = d3
          .line<(typeof chartSeriesData)[number]>()
          .x((_, i) => xScale(i))
          .y((d) => yScale(d.up))
          .curve(d3.curveMonotoneX);

        g.append('path').datum(chartSeriesData).attr('fill', 'url(#bw-up-grad)').attr('d', upArea);
        g.append('path')
          .datum(chartSeriesData)
          .attr('fill', 'none')
          .attr('stroke', '#34D399')
          .attr('stroke-width', 2.2)
          .attr('d', upLine);
      }
    }

    // Threshold Reference Line if within visible yMax
    if (thresholdLineVal > 0 && thresholdLineVal <= yMax) {
      const ty = yScale(thresholdLineVal);
      g.append('line')
        .attr('x1', 0)
        .attr('x2', innerW)
        .attr('y1', ty)
        .attr('y2', ty)
        .attr('stroke', '#F43F5E')
        .attr('stroke-width', 1.3)
        .attr('stroke-dasharray', '5,4');
      g.append('text')
        .attr('x', innerW - 4)
        .attr('y', ty - 5)
        .attr('text-anchor', 'end')
        .attr('fill', '#FDA4AF')
        .style('font-size', '10px')
        .style('font-family', 'JetBrains Mono, monospace')
        .text(`Threshold: ${thresholdLineVal} Mbps`);
    }

    // Axes
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(5)
      .tickFormat((d) => `${Number(d)}M`);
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

    const tickIndices = chartSeriesData
      .map((_, i) => i)
      .filter(
        (i) =>
          i === 0 ||
          i === chartSeriesData.length - 1 ||
          i % Math.max(1, Math.floor(chartSeriesData.length / 5)) === 0
      );
    const xAxis = d3
      .axisBottom(xScale)
      .tickValues(tickIndices)
      .tickFormat((val) => chartSeriesData[Math.round(Number(val))]?.time || '');
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(xAxis)
      .call((sel) => sel.select('.domain').attr('stroke', '#3C327D'))
      .call((sel) => sel.selectAll('line').attr('stroke', '#3C327D'))
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', '#9E97C8')
          .style('font-size', '10px')
          .style('font-family', 'JetBrains Mono, monospace')
      );

    // Interactive Hover Line & Point Markers
    if (hoverIdx !== null && chartSeriesData[hoverIdx]) {
      const hoveredPt = chartSeriesData[hoverIdx];
      const hx = xScale(hoverIdx);
      g.append('line')
        .attr('x1', hx)
        .attr('x2', hx)
        .attr('y1', 0)
        .attr('y2', innerH)
        .attr('stroke', '#38BDF8')
        .attr('stroke-width', 1.2)
        .attr('stroke-dasharray', '3,3');

      if (selectedSeriesScope === 'COMPARE') {
        for (const port of ponPorts) {
          const pt = hoveredPt.perPon[port.id];
          if (!pt) continue;
          const yVal =
            metricView === 'down'
              ? pt.downMbps
              : metricView === 'up'
              ? pt.upMbps
              : pt.totalMbps;
          g.append('circle')
            .attr('cx', hx)
            .attr('cy', yScale(yVal))
            .attr('r', 4)
            .attr('fill', PON_COLORS[port.id] || '#38BDF8')
            .attr('stroke', '#110C2E')
            .attr('stroke-width', 1.5);
        }
      } else {
        if (metricView === 'both' || metricView === 'down') {
          g.append('circle')
            .attr('cx', hx)
            .attr('cy', yScale(hoveredPt.down))
            .attr('r', 4.5)
            .attr('fill', '#A78BFA')
            .attr('stroke', '#FFFFFF')
            .attr('stroke-width', 1.5);
        }
        if (metricView === 'both' || metricView === 'up') {
          g.append('circle')
            .attr('cx', hx)
            .attr('cy', yScale(hoveredPt.up))
            .attr('r', 4.5)
            .attr('fill', '#34D399')
            .attr('stroke', '#FFFFFF')
            .attr('stroke-width', 1.5);
        }
      }
    }

    const handlePointerHover = (event: MouseEvent | TouchEvent) => {
      const [mx] = d3.pointer(event);
      const idx = Math.round(xScale.invert(mx));
      const clamped = Math.max(0, Math.min(chartSeriesData.length - 1, idx));
      setHoverIdx(clamped);

      const wrapEl = chartWrapRef.current;
      if (wrapEl) {
        const rect = wrapEl.getBoundingClientRect();
        const wrapW = Math.max(260, rect.width);
        const wrapH = Math.max(220, rect.height);
        const touch = 'touches' in event && event.touches.length > 0 ? event.touches[0] : null;
        const clientX = touch ? touch.clientX : 'clientX' in event ? event.clientX : rect.left;
        const clientY = touch ? touch.clientY : 'clientY' in event ? event.clientY : rect.top + wrapH / 2;
        const relX = clientX - rect.left;
        const relY = clientY - rect.top;

        const tooltipW = Math.min(332, Math.max(230, wrapW - 16));
        const preferRight = relX + 14 + tooltipW <= wrapW - 8;
        const rawLeft = preferRight ? relX + 14 : relX - tooltipW - 14;
        const leftPx = Math.max(8, Math.min(wrapW - tooltipW - 8, rawLeft));
        const estimatedH = 225;
        const topPx = Math.max(6, Math.min(Math.max(6, wrapH - estimatedH), relY - 56));
        setHoverCoords({ leftPx, topPx, widthPx: tooltipW });
      }
    };

    // Transparent hover overlay
    g.append('rect')
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('mousemove', handlePointerHover)
      .on('touchstart', handlePointerHover, { passive: true })
      .on('touchmove', handlePointerHover, { passive: true })
      .on('mouseleave', () => {
        setHoverIdx(null);
        setHoverCoords(null);
      });
  }, [chartSeriesData, ponPorts, selectedSeriesScope, metricView, thresholds, hoverIdx]);

  // Render D3.js Grouped Bar Chart per PON (Download vs Upload vs Peak vs Limit)
  useEffect(() => {
    const svgEl = groupedBarSvgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = 460;
    const height = 250;
    const margin = { top: 20, right: 16, bottom: 34, left: 48 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const groups = ponMetrics.map((m) => m.port.id);
    const subKeys = ['Download', 'Upload', 'Peak'] as const;
    const colorMap: Record<string, string> = {
      Download: '#8B5CF6',
      Upload: '#34D399',
      Peak: '#38BDF8',
    };

    const x0 = d3.scaleBand().domain(groups).rangeRound([0, innerW]).paddingInner(0.24);
    const x1 = d3.scaleBand().domain(subKeys).rangeRound([0, x0.bandwidth()]).padding(0.12);

    const maxBarVal = Math.max(
      100,
      ...ponMetrics.map((m) =>
        Math.max(m.evalInfo.downMbps, m.evalInfo.upMbps, m.peakTotal, m.evalInfo.threshold.maxMbps * 0.5)
      )
    );
    const y = d3.scaleLinear().domain([0, Math.ceil((maxBarVal * 1.15) / 50) * 50]).rangeRound([innerH, 0]);

    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .call((sel) =>
        sel.selectAll('line').attr('stroke', '#2B2261').attr('stroke-dasharray', '3,3')
      );

    const ponGroups = g
      .selectAll('g.pon-bar-group')
      .data(ponMetrics)
      .enter()
      .append('g')
      .attr('class', 'pon-bar-group')
      .attr('transform', (d) => `translate(${x0(d.port.id) || 0},0)`);

    ponGroups
      .selectAll('rect')
      .data((d) => [
        { key: 'Download', val: d.evalInfo.downMbps },
        { key: 'Upload', val: d.evalInfo.upMbps },
        { key: 'Peak', val: d.peakTotal },
      ])
      .enter()
      .append('rect')
      .attr('x', (d) => x1(d.key) || 0)
      .attr('y', (d) => y(d.val))
      .attr('width', x1.bandwidth())
      .attr('height', (d) => Math.max(0, innerH - y(d.val)))
      .attr('rx', 3)
      .attr('fill', (d) => colorMap[d.key]);

    // Draw threshold cap tick on each PON band if inside y domain
    ponGroups
      .filter((d) => d.evalInfo.threshold.maxMbps <= y.domain()[1])
      .append('line')
      .attr('x1', 0)
      .attr('x2', x0.bandwidth())
      .attr('y1', (d) => y(d.evalInfo.threshold.maxMbps))
      .attr('y2', (d) => y(d.evalInfo.threshold.maxMbps))
      .attr('stroke', '#FB7185')
      .attr('stroke-width', 1.6)
      .attr('stroke-dasharray', '3,2');

    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(x0))
      .call((sel) => sel.select('.domain').attr('stroke', '#3C327D'))
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', '#E2E8F0')
          .style('font-size', '11px')
          .style('font-family', 'JetBrains Mono, monospace')
      );

    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickFormat((d) => `${Number(d)}M`)
      )
      .call((sel) => sel.select('.domain').attr('stroke', '#3C327D'))
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', '#B5AFDA')
          .style('font-size', '10px')
          .style('font-family', 'JetBrains Mono, monospace')
      );
  }, [ponMetrics]);

  const hoveredSample = hoverIdx !== null ? chartSeriesData[hoverIdx] : null;

  // Build deterministic VLAN metadata & color mapping from configured VLANs + ONUs
  const vlanMetaIndex = useMemo(() => {
    const map = new Map<
      number,
      {
        id: number;
        name: string;
        type: string;
        onlineOnus: number;
        totalOnus: number;
        portOnlineOnus: Record<string, number>;
        portTotalOnus: Record<string, number>;
      }
    >();

    for (const v of vlans) {
      map.set(v.id, {
        id: v.id,
        name: v.name,
        type: v.type,
        onlineOnus: 0,
        totalOnus: 0,
        portOnlineOnus: {},
        portTotalOnus: {},
      });
    }

    for (const onu of onus) {
      const vid = Number.isFinite(onu.vlanId) && onu.vlanId > 0 ? Math.round(onu.vlanId) : 201;
      const cur = map.get(vid) || {
        id: vid,
        name: `VLAN ${vid}`,
        type: 'Detected',
        onlineOnus: 0,
        totalOnus: 0,
        portOnlineOnus: {},
        portTotalOnus: {},
      };
      cur.totalOnus += 1;
      cur.portTotalOnus[onu.ponPortId] = (cur.portTotalOnus[onu.ponPortId] || 0) + 1;
      if (onu.status === 'Online' && onu.active !== false) {
        cur.onlineOnus += 1;
        cur.portOnlineOnus[onu.ponPortId] = (cur.portOnlineOnus[onu.ponPortId] || 0) + 1;
      }
      map.set(vid, cur);
    }

    const sortedIds = Array.from(map.keys()).sort((a, b) => a - b);
    const colorMap = new Map<number, string>();
    sortedIds.forEach((vid, i) => {
      colorMap.set(vid, VLAN_PALETTE[i % VLAN_PALETTE.length]);
    });

    return { map, colorMap };
  }, [vlans, onus]);

  // Compute detailed per-VLAN traffic breakdown for the currently hovered timestamp & chart scope
  const hoveredVlanBreakdown = useMemo<{
    rows: VlanHoverBreakdownRow[];
    totalDownMbps: number;
    totalUpMbps: number;
    totalMbps: number;
  } | null>(() => {
    if (!hoveredSample) return null;

    const totalsByVlan = new Map<number, { down: number; up: number }>();

    const distributePortTrafficByVlan = (portId: string, downMbps: number, upMbps: number) => {
      if (downMbps <= 0 && upMbps <= 0) return;
      const portOnus = onus.filter(
        (o) => o.ponPortId === portId && o.status === 'Online' && o.active !== false
      );
      if (portOnus.length === 0) {
        const portObj = ponPorts.find((p) => p.id === portId);
        const fallbackVid = portObj && portObj.pvid > 1 ? portObj.pvid : 201;
        const cur = totalsByVlan.get(fallbackVid) || { down: 0, up: 0 };
        cur.down += downMbps;
        cur.up += upMbps;
        totalsByVlan.set(fallbackVid, cur);
        return;
      }

      const buckets = new Map<number, { rawDown: number; rawUp: number; count: number }>();
      let sumRawDown = 0;
      let sumRawUp = 0;
      for (const o of portOnus) {
        const vid = Number.isFinite(o.vlanId) && o.vlanId > 0 ? Math.round(o.vlanId) : 201;
        const cur = buckets.get(vid) || { rawDown: 0, rawUp: 0, count: 0 };
        const rDown = Math.max(0, o.rxMbps || 0);
        const rUp = Math.max(0, o.txMbps || 0);
        cur.rawDown += rDown;
        cur.rawUp += rUp;
        cur.count += 1;
        sumRawDown += rDown;
        sumRawUp += rUp;
        buckets.set(vid, cur);
      }

      for (const [vid, bucket] of buckets.entries()) {
        const dShare = sumRawDown > 0 ? bucket.rawDown / sumRawDown : bucket.count / portOnus.length;
        const uShare = sumRawUp > 0 ? bucket.rawUp / sumRawUp : bucket.count / portOnus.length;
        const cur = totalsByVlan.get(vid) || { down: 0, up: 0 };
        cur.down += downMbps * dShare;
        cur.up += upMbps * uShare;
        totalsByVlan.set(vid, cur);
      }
    };

    const isAllScope = selectedSeriesScope === 'ALL' || selectedSeriesScope === 'COMPARE';
    if (isAllScope) {
      const recordedPerVlan = hoveredSample.perVlan;
      const recordedEntries = recordedPerVlan ? Object.entries(recordedPerVlan) : [];
      if (recordedEntries.length > 0) {
        for (const [vidStr, pt] of recordedEntries) {
          const vid = Number(vidStr);
          if (!Number.isFinite(vid) || !pt) continue;
          totalsByVlan.set(vid, {
            down: Math.max(0, pt.downMbps || 0),
            up: Math.max(0, pt.upMbps || 0),
          });
        }
      } else {
        for (const port of ponPorts) {
          const pt = hoveredSample.perPon[port.id];
          if (pt) {
            distributePortTrafficByVlan(port.id, pt.downMbps || 0, pt.upMbps || 0);
          }
        }
      }
    } else {
      const pt = hoveredSample.perPon[selectedSeriesScope];
      if (pt) {
        distributePortTrafficByVlan(selectedSeriesScope, pt.downMbps || 0, pt.upMbps || 0);
      }
    }

    let sumDown = 0;
    let sumUp = 0;
    for (const val of totalsByVlan.values()) {
      sumDown += val.down;
      sumUp += val.up;
    }

    const totalDownMbps = Number(sumDown.toFixed(1));
    const totalUpMbps = Number(sumUp.toFixed(1));
    const totalMbps = Number((sumDown + sumUp).toFixed(1));
    const activeTotalForShare =
      metricView === 'down' ? sumDown : metricView === 'up' ? sumUp : sumDown + sumUp;

    const rows: VlanHoverBreakdownRow[] = Array.from(totalsByVlan.entries())
      .map(([vid, val], idx) => {
        const meta = vlanMetaIndex.map.get(vid);
        const down = Number(val.down.toFixed(1));
        const up = Number(val.up.toFixed(1));
        const total = Number((val.down + val.up).toFixed(1));
        const metricValue =
          metricView === 'down' ? val.down : metricView === 'up' ? val.up : val.down + val.up;
        const sharePct =
          activeTotalForShare > 0
            ? Number(((metricValue / activeTotalForShare) * 100).toFixed(1))
            : 0;
        const onlineCount = isAllScope
          ? meta?.onlineOnus ?? 0
          : meta?.portOnlineOnus[selectedSeriesScope] ?? 0;
        const totalCount = isAllScope
          ? meta?.totalOnus ?? 0
          : meta?.portTotalOnus[selectedSeriesScope] ?? 0;
        return {
          vlanId: vid,
          name: meta?.name || `VLAN ${vid}`,
          type: meta?.type || 'Service',
          color: vlanMetaIndex.colorMap.get(vid) || VLAN_PALETTE[idx % VLAN_PALETTE.length],
          onlineOnus: onlineCount,
          totalOnus: totalCount,
          downMbps: down,
          upMbps: up,
          totalMbps: total,
          sharePct,
        };
      })
      .filter((r) => r.totalMbps > 0 || r.onlineOnus > 0)
      .sort((a, b) => {
        const av =
          metricView === 'down' ? a.downMbps : metricView === 'up' ? a.upMbps : a.totalMbps;
        const bv =
          metricView === 'down' ? b.downMbps : metricView === 'up' ? b.upMbps : b.totalMbps;
        return bv - av;
      });

    return { rows, totalDownMbps, totalUpMbps, totalMbps };
  }, [hoveredSample, selectedSeriesScope, metricView, onus, ponPorts, vlanMetaIndex]);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="w-5 h-5 text-cyan-400" />
            <h1 className="text-base sm:text-lg font-semibold text-white">
              Total OLT & PON-by-PON Bandwidth, Ping, Power & SFP Diagnostics
            </h1>
          </div>
          <p className="text-xs text-[#9E97C8] mt-0.5">
            মোট OLT ব্যান্ডউইথ এবং প্রতিটি PON (PON1–PON4) এর Download, Upload, Peak/Average, Ping, Optical Power ও SFP পাওয়ার/পিং সমস্যা
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            role="group"
            aria-label="Bandwidth section view"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2C2366]"
          >
            <button
              type="button"
              onClick={() => setViewSection('all')}
              className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewSection === 'all' ? 'bg-violet-600 text-white' : 'text-[#A69FD1] hover:text-white'
              }`}
            >
              Heat Map + Charts
            </button>
            <button
              type="button"
              onClick={() => setViewSection('heatmap')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewSection === 'heatmap'
                  ? 'bg-amber-600 text-white'
                  : 'text-amber-300 hover:text-white'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Heat Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewSection('charts')}
              className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewSection === 'charts' ? 'bg-violet-600 text-white' : 'text-[#A69FD1] hover:text-white'
              }`}
            >
              Charts &amp; Tables
            </button>
          </div>
          <button
            type="button"
            onClick={runLivePingCheck}
            disabled={pingLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-55 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${pingLoading ? 'animate-spin' : ''}`} />
            <span>{pingLoading ? 'Testing Ping...' : 'Ping Test OLT & PONs'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenThresholdSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-violet-200 border border-[#3E3394] font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Configure dBm & Mbps Thresholds</span>
          </button>
        </div>
      </div>

      {/* Total OLT Bandwidth KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8]">Total OLT Bandwidth</div>
          <div className="text-xl font-bold font-mono text-white tabular-nums mt-1">
            {totalOltStats.totalNow} <span className="text-xs font-normal text-cyan-300">Mbps</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] mt-1 tabular-nums">
            Peak {totalOltStats.peakTotal}M · Avg {totalOltStats.avgTotal}M ({totalOltStats.utilPct}%)
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="flex items-center justify-between text-[#9E97C8]">
            <span>Total Download (Egress)</span>
            <ArrowDown className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div className="text-xl font-bold font-mono text-violet-300 tabular-nums mt-1">
            {totalOltStats.downNow} <span className="text-xs font-normal">Mbps</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] mt-1 tabular-nums">
            Peak {totalOltStats.peakDown}M · Avg {totalOltStats.avgDown}M
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="flex items-center justify-between text-[#9E97C8]">
            <span>Total Upload (Ingress)</span>
            <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums mt-1">
            {totalOltStats.upNow} <span className="text-xs font-normal">Mbps</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] mt-1 tabular-nums">
            Peak {totalOltStats.peakUp}M · Avg {totalOltStats.avgUp}M
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="flex items-center justify-between text-[#9E97C8]">
            <span>OLT Ping & Uplink</span>
            <Wifi className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-1">
            {probeResult ? (probeResult.reachable ? `${probeResult.latencyMs} ms` : 'Timeout') : '--'}
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] mt-1 tabular-nums">
            Uplink: {totalOltStats.activeUplinkRate} Mbps · {systemInfo.mgmtIp}
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 col-span-2 lg:col-span-1 ${
            totalOltStats.sfpAndPingIssuesCount > 0
              ? 'bg-rose-500/10 border-rose-500/45'
              : 'bg-[#181242] border-emerald-500/35'
          }`}
        >
          <div className="flex items-center justify-between text-[#C4BEE8]">
            <span>SFP Power & Ping সমস্যা</span>
            {totalOltStats.sfpAndPingIssuesCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            )}
          </div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              totalOltStats.sfpAndPingIssuesCount > 0 ? 'text-rose-400' : 'text-emerald-300'
            }`}
          >
            {totalOltStats.sfpAndPingIssuesCount} PONs
          </div>
          <div className="text-[11px] text-[#B5AFDA] mt-1">
            {totalOltStats.sfpAndPingIssuesCount > 0
              ? 'নিচে SFP/Ping বিস্তারিত দেখুন'
              : 'সব SFP পাওয়ার ও পিং স্বাভাবিক'}
          </div>
        </div>
      </div>

      {/* Real-Time PON Port Bandwidth Threshold Heat Map */}
      {viewSection !== 'charts' && (
        <PonBandwidthHeatMap
          items={heatMapItems}
          ponHistory={ponHistory}
          onSelectPort={onSelectPort}
          onNavigateToOnuPon={onNavigateToOnuPon}
          onOpenThresholdSettings={onOpenThresholdSettings}
        />
      )}

      {/* D3.js Visualizations Grid: Real-Time Ingress/Egress + PON Comparison */}
      {viewSection !== 'heatmap' && (
      <>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left 8 cols: D3.js Real-time Ingress/Egress Line Chart */}
        <div className="xl:col-span-8 rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Real-Time Ingress (Upload) & Egress (Download) Bandwidth — D3.js
              </h2>
              <p className="text-[11px] text-[#9E97C8]">
                পোর্ট অনুযায়ী রিয়েল-টাইম ডাউনলোড/আপলোড গ্রাফ এবং থ্রেশহোল্ড সীমা
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="flex items-center gap-1 bg-[#110C2E] border border-[#2C2366] rounded-lg p-1">
                {(['ALL', 'COMPARE', ...ponPorts.map((p) => p.id)] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setSelectedSeriesScope(scope)}
                    className={`px-2 py-1 rounded font-mono text-[11px] cursor-pointer ${
                      selectedSeriesScope === scope
                        ? 'bg-violet-600 text-white font-semibold'
                        : 'text-[#A69FD1] hover:text-white'
                    }`}
                  >
                    {scope === 'ALL' ? 'All OLT' : scope === 'COMPARE' ? 'Compare 4 PON' : scope}
                  </button>
                ))}
              </div>

              <select
                value={metricView}
                onChange={(e) => setMetricView(e.target.value as 'both' | 'down' | 'up')}
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-[11px] text-white"
              >
                <option value="both">Down + Up</option>
                <option value="down">Download Only</option>
                <option value="up">Upload Only</option>
              </select>
            </div>
          </div>

          {/* Peak & Average Readout Bar for selected scope */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 font-mono text-[11px] tabular-nums">
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Now Down</span>
              <span className="text-violet-300 font-semibold">{scopeSummaryStats.nowDown}M</span>
            </div>
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Peak Down</span>
              <span className="text-white font-semibold">{scopeSummaryStats.peakDown}M</span>
            </div>
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Avg Down</span>
              <span className="text-slate-200">{scopeSummaryStats.avgDown}M</span>
            </div>
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Now Up</span>
              <span className="text-emerald-300 font-semibold">{scopeSummaryStats.nowUp}M</span>
            </div>
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Peak Up</span>
              <span className="text-white font-semibold">{scopeSummaryStats.peakUp}M</span>
            </div>
            <div>
              <span className="text-[#8D85BA] block text-[10px]">Avg Up</span>
              <span className="text-slate-200">{scopeSummaryStats.avgUp}M</span>
            </div>
          </div>

          <div className="relative rounded-xl bg-[#110C2E] border border-[#28205C] p-3">
            {/* Fixed-height hover telemetry summary strip (prevents chart layout jump) */}
            <div className="mb-2 min-h-[34px] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-[#181242] border border-[#2C2366] rounded-lg px-3 py-1.5 tabular-nums">
              {hoveredSample ? (
                <>
                  <span className="text-cyan-300 font-semibold">
                    Time: {hoveredSample.time} ·{' '}
                    {selectedSeriesScope === 'ALL'
                      ? 'All OLT'
                      : selectedSeriesScope === 'COMPARE'
                      ? 'Compare 4 PON'
                      : selectedSeriesScope}
                  </span>
                  {selectedSeriesScope === 'COMPARE' ? (
                    <div className="flex flex-wrap items-center gap-3">
                      {ponPorts.map((p) => {
                        const pt = hoveredSample.perPon[p.id];
                        return (
                          <span key={p.id} style={{ color: PON_COLORS[p.id] || '#fff' }}>
                            {p.id}: {pt ? pt.totalMbps.toFixed(1) : '0'}M (↓{pt?.downMbps.toFixed(0) || 0} ↑
                            {pt?.upMbps.toFixed(0) || 0})
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex items-center gap-4">
                      <span className="text-violet-300">Download: {hoveredSample.down} Mbps</span>
                      <span className="text-emerald-300">Upload: {hoveredSample.up} Mbps</span>
                      <span className="text-white font-semibold">Total: {hoveredSample.total} Mbps</span>
                    </div>
                  )}
                </>
              ) : (
                <span className="text-[#8D85BA]">
                  Hover or drag across the chart to inspect real-time per-VLAN traffic breakdown
                </span>
              )}
            </div>

            <div ref={chartWrapRef} className="relative w-full">
              <div className="w-full overflow-x-auto">
                <svg
                  ref={timeSeriesSvgRef}
                  viewBox="0 0 820 270"
                  className="w-full min-w-[560px] h-[250px]"
                  role="img"
                  aria-label="D3.js real-time ingress and egress bandwidth chart"
                />
              </div>

              {/* Real-Time Floating Per-VLAN Breakdown Tooltip */}
              {hoveredSample && hoverCoords && hoveredVlanBreakdown && (
                <div
                  role="status"
                  aria-live="polite"
                  style={{
                    left: `${hoverCoords.leftPx}px`,
                    top: `${hoverCoords.topPx}px`,
                    width: `${hoverCoords.widthPx}px`,
                  }}
                  className="pointer-events-none absolute z-30 rounded-xl bg-[#0B0822]/95 backdrop-blur-md border border-cyan-400/45 shadow-2xl shadow-black/70 p-3 text-[11px] text-slate-200"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#28205C]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
                      <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                        {hoveredSample.time}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1D164A] text-violet-200 border border-[#342B75] truncate">
                        {selectedSeriesScope === 'ALL'
                          ? 'All OLT'
                          : selectedSeriesScope === 'COMPARE'
                          ? '4-PON Compare'
                          : selectedSeriesScope}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-white tabular-nums shrink-0">
                      {hoveredSample.total} Mbps
                    </span>
                  </div>

                  <div className="mt-1.5 mb-2 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#9E97C8]">
                    <span>
                      Per-VLAN Breakdown ({hoveredVlanBreakdown.rows.length} VLAN
                      {hoveredVlanBreakdown.rows.length === 1 ? '' : 's'})
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-violet-300">↓{hoveredSample.down}M</span>
                      <span className="text-emerald-300">↑{hoveredSample.up}M</span>
                    </span>
                  </div>

                  {hoveredVlanBreakdown.rows.length === 0 ? (
                    <div className="py-2 text-center text-[10px] text-[#8D85BA]">
                      No active VLAN traffic recorded at this timestamp.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {hoveredVlanBreakdown.rows.slice(0, 6).map((row) => (
                        <div key={row.vlanId} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: row.color }}
                              />
                              <span className="font-mono font-semibold text-white shrink-0">
                                VLAN {row.vlanId}
                              </span>
                              <span className="text-[10px] text-[#9E97C8] truncate">
                                {row.name}
                              </span>
                              {row.totalOnus > 0 && (
                                <span className="text-[9px] font-mono text-[#7D75AD] shrink-0">
                                  ({row.onlineOnus} ONU)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0 text-[10px]">
                              {metricView !== 'up' && (
                                <span className="text-violet-300">↓{row.downMbps.toFixed(1)}</span>
                              )}
                              {metricView !== 'down' && (
                                <span className="text-emerald-300">↑{row.upMbps.toFixed(1)}</span>
                              )}
                              <span className="text-white font-semibold">
                                {metricView === 'down'
                                  ? row.downMbps.toFixed(1)
                                  : metricView === 'up'
                                  ? row.upMbps.toFixed(1)
                                  : row.totalMbps.toFixed(1)}
                                M
                              </span>
                              <span className="text-cyan-300 w-8 text-right">
                                {row.sharePct.toFixed(0)}%
                              </span>
                            </div>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#1C1547] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-75"
                              style={{
                                width: `${Math.max(2, Math.min(100, row.sharePct))}%`,
                                backgroundColor: row.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}

                      {hoveredVlanBreakdown.rows.length > 6 && (
                        <div className="pt-1 border-t border-[#241D52] flex items-center justify-between text-[10px] font-mono text-[#9E97C8] tabular-nums">
                          <span>+{hoveredVlanBreakdown.rows.length - 6} more VLANs</span>
                          <span>
                            {hoveredVlanBreakdown.rows
                              .slice(6)
                              .reduce(
                                (sum, r) =>
                                  sum +
                                  (metricView === 'down'
                                    ? r.downMbps
                                    : metricView === 'up'
                                    ? r.upMbps
                                    : r.totalMbps),
                                0
                              )
                              .toFixed(1)}
                            M
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#B5AFDA]">
              {selectedSeriesScope === 'COMPARE' ? (
                ponPorts.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1.5 font-mono">
                    <span
                      className="w-3 h-0.5 inline-block"
                      style={{ backgroundColor: PON_COLORS[p.id] || '#38BDF8' }}
                    />
                    <span>{p.id}</span>
                  </span>
                ))
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-violet-400 inline-block" />
                    <span>Download (Egress Mbps)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
                    <span>Upload (Ingress Mbps)</span>
                  </span>
                </>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-t border-dashed border-rose-400 inline-block" />
                <span>Mbps Alert Threshold</span>
              </span>
            </div>
          </div>
        </div>

        {/* Right 4 cols: D3.js PON-by-PON Grouped Comparison Bar Chart */}
        <div className="xl:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">PON-by-PON Bandwidth & Peak (D3.js)</h2>
            <p className="text-[11px] text-[#9E97C8]">
              প্রতিটি PON পোর্টের বর্তমান Download, Upload ও Peak তুলনা
            </p>
          </div>

          <div className="rounded-xl bg-[#110C2E] border border-[#28205C] p-3">
            <svg
              ref={groupedBarSvgRef}
              viewBox="0 0 460 250"
              className="w-full h-[240px]"
              role="img"
              aria-label="D3.js grouped PON bandwidth bar chart"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#B5AFDA]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-violet-500 inline-block" />
              <span>Download</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
              <span>Upload</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
              <span>Peak Total</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t border-dashed border-rose-400 inline-block" />
              <span>Max Limit</span>
            </span>
          </div>
        </div>
      </div>

      {/* PON-by-PON Bandwidth, Upload, Download, Ping, Power & SFP Power/Ping Problem Table */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2D2468] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              PON by PON — Bandwidth, Download, Upload, Ping, Optical Power ও SFP সমস্যা
            </h2>
            <p className="text-[11px] text-[#9E97C8]">
              প্রতিটি PON SFP মডিউলের Tx/Rx dBm পাওয়ার, তাপমাত্রা, বায়াস কারেন্ট, পিং RTT এবং থ্রেশহোল্ড অ্যালার্ট
            </p>
          </div>
          {probeResult && (
            <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
              OLT Probe: {probeResult.reachable ? `${probeResult.latencyMs}ms OK` : 'Timeout'} ·{' '}
              {probeResult.checkedAt}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] bg-[#140E38] text-[#B5AFDA]">
                <th className="py-3 px-4 whitespace-nowrap">PON Port</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Length (Trunk / Max / Avg)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Bandwidth (Total / Limit)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Download / Upload</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Peak / Average</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Ping (RTT / Loss)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Tx → রোডে বের (Road Out)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">রিসিভ (OLT Rx / ONU Rx)</th>
                <th className="py-3 px-4 whitespace-nowrap">এসএফটির পাওয়ার ও পিং সমস্যা (SFP/Ping Status)</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58] tabular-nums">
              {ponMetrics.map((m) => {
                const { port, evalInfo } = m;
                const hasAnyIssue = evalInfo.hasSfpIssue || evalInfo.hasAlert || m.pingProblem;
                return (
                  <tr key={port.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-bold text-sm ${
                            port.status === 'Up' ? 'text-white' : 'text-slate-400'
                          }`}
                        >
                          {port.label}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            port.status === 'Up'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : 'bg-slate-700/30 text-slate-400 border-slate-600/40'
                          }`}
                        >
                          {port.status}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-[#9E97C8] mt-0.5">
                        {port.slotPort} · {m.onlineCount}/{m.totalOnuCount} ONUs
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div className="text-white font-semibold">
                        {m.roadMetrics.displayLengthM > 0
                          ? `${m.roadMetrics.displayLengthM.toLocaleString()} m`
                          : 'Not Set'}
                      </div>
                      <div className="text-[10.5px] text-[#9E97C8]">
                        {m.roadMetrics.trunkLengthM > 0
                          ? `Trunk ${m.roadMetrics.trunkLengthM}m`
                          : 'Trunk --'}
                        {m.roadMetrics.avgOnuM > 0 ? ` · Avg ${m.roadMetrics.avgOnuM}m` : ''}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          evalInfo.mbpsExceeded ? 'text-rose-400' : 'text-white'
                        }`}
                      >
                        {evalInfo.aggregateMbps.toFixed(1)} Mbps
                      </div>
                      <div className="text-[10.5px] text-[#9E97C8]">
                        Limit {evalInfo.threshold.maxMbps}M · {m.utilPct}%
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div className="text-violet-300 font-semibold">↓ {evalInfo.downMbps} Mbps</div>
                      <div className="text-emerald-300">↑ {evalInfo.upMbps} Mbps</div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div className="text-cyan-300">Peak {m.peakTotal}M</div>
                      <div className="text-[10.5px] text-[#9E97C8]">Avg {m.avgTotal}M</div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          m.ponPingMs === null || m.ponPingMs > 25 ? 'text-rose-400' : 'text-emerald-300'
                        }`}
                      >
                        {m.ponPingMs !== null ? `${m.ponPingMs} ms` : 'Timeout'}
                      </div>
                      <div
                        className={`text-[10.5px] ${
                          m.avgLossPct > 0 ? 'text-amber-300' : 'text-[#9E97C8]'
                        }`}
                      >
                        Loss {m.avgLossPct}%
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div className="text-cyan-300 font-semibold">
                        {m.roadMetrics.roadExitDbm !== null
                          ? `রোড ${m.roadMetrics.roadExitDbm > 0 ? '+' : ''}${m.roadMetrics.roadExitDbm.toFixed(2)} dBm`
                          : '--'}
                      </div>
                      <div className="text-[10.5px] text-[#C4BEE8]">
                        SFP Tx{' '}
                        {m.roadMetrics.sfpTxDbm !== null
                          ? `${m.roadMetrics.sfpTxDbm > 0 ? '+' : ''}${m.roadMetrics.sfpTxDbm.toFixed(2)}${
                              m.roadMetrics.txIsEstimated ? ' (Est)' : ''
                            }`
                          : '--'}
                        {m.roadMetrics.roadFirstTjDbm !== null ? ` · TJ1 ${m.roadMetrics.roadFirstTjDbm.toFixed(1)}` : ''}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <div className="text-emerald-300 font-semibold">
                        OLT {m.roadMetrics.oltRxDbm !== null ? `${m.roadMetrics.oltRxDbm.toFixed(2)} dBm` : '--'}
                        {port.temperatureC !== null ? ` · ${port.temperatureC.toFixed(0)}°C` : ''}
                      </div>
                      <div
                        className={`text-[10.5px] ${
                          evalInfo.worstOnuRxDbm !== null &&
                          evalInfo.worstOnuRxDbm < evalInfo.threshold.minRxDbm
                            ? 'text-rose-400 font-semibold'
                            : evalInfo.weakOnusCount > 0
                            ? 'text-amber-300'
                            : 'text-[#9E97C8]'
                        }`}
                      >
                        ONU গড় {evalInfo.avgOnuRxDbm !== null ? `${evalInfo.avgOnuRxDbm}dBm` : '--'} / Min{' '}
                        {evalInfo.worstOnuRxDbm !== null ? `${evalInfo.worstOnuRxDbm.toFixed(1)}` : '--'}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      {hasAnyIssue ? (
                        <div className="flex flex-col gap-1">
                          {[...evalInfo.alertSummary, ...evalInfo.sfpIssueReasons].map((issue, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 text-[11px] text-rose-300 font-medium"
                            >
                              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                              <span>{issue}</span>
                            </span>
                          ))}
                          {m.pingProblem && m.ponPingMs === null && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-rose-300">
                              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                              <span>PON Ping Unreachable</span>
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>SFP Power & Ping Normal</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectPort(port.id)}
                        className="px-2.5 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
                      >
                        SFP Info
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigateToOnuPon(port.id)}
                        className="px-2.5 py-1 rounded bg-violet-600/80 hover:bg-violet-500 text-white cursor-pointer"
                      >
                        ONUs ({m.totalOnuCount})
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Uplink SFP / GE / XGE Complete Information (Length, Power, Download/Upload BW, Ping, TG-to-TG) */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                OLT Uplinks Information — Length, Optical Power, Download/Upload BW, Ping &amp; TG-to-TG
              </h2>
              <p className="text-[11px] text-[#9E97C8]">
                Click any uplink port to inspect DDM, edit cable length, or verify TG-to-TG trunk loss
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPortInsights && (
              <button
                type="button"
                onClick={() => onOpenPortInsights()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400/60 cursor-pointer"
              >
                <Activity className="w-3 h-3" />
                <span>Port Insights</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCopperUplinks((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                showCopperUplinks
                  ? 'bg-violet-600/30 border-violet-400/50 text-violet-100'
                  : 'bg-[#110C2E] border-[#2C2468] text-[#9E97C8] hover:text-white'
              }`}
            >
              {showCopperUplinks ? 'Hide Copper GE' : 'Show Copper GE'}
            </button>
            <button
              type="button"
              onClick={runLivePingCheck}
              disabled={pingLoading}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-400/40 text-cyan-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${pingLoading ? 'animate-spin' : ''}`} />
              <span>Ping Uplinks</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {uplinkSummaries
            .filter((u) => showCopperUplinks || u.isFiber || u.isUp)
            .map((u) => {
              const p = u.port;
              const hasErr =
                p.crcErrors > 0 ||
                p.dropErrors > 0 ||
                (p.temperatureC ?? 0) > 60 ||
                u.faultSpanCount > 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPort(p.id)}
                  className={`rounded-lg bg-[#110C2E] border p-3.5 text-left cursor-pointer space-y-2 transition-colors ${
                    u.isUp
                      ? 'border-emerald-500/40 hover:border-cyan-400/60'
                      : 'border-[#28205C] hover:border-cyan-400/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-white truncate">
                        {p.label} <span className="text-[10px] text-[#8B83B8]">({p.slotPort})</span>
                      </div>
                      <div className="text-[10.5px] text-[#9E97C8] truncate">{u.peerName}</div>
                    </div>
                    <span
                      className={`text-[10.5px] font-mono font-semibold shrink-0 ${
                        u.isUp ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {p.status} · {p.speed}
                    </span>
                  </div>

                  {/* Bandwidth DL / UL & Total */}
                  <div className="pt-1.5 border-t border-[#221A4E] flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-emerald-300">↓DL {u.downloadMbps.toFixed(1)}M</span>
                    <span className="text-amber-300">↑UL {u.uploadMbps.toFixed(1)}M</span>
                    <span className="text-cyan-300 font-semibold">{u.totalMbps.toFixed(1)}M</span>
                  </div>

                  {/* Optical Power (Cable Tx / Rx & Road Out) & Length */}
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-[#B5AFDA] tabular-nums gap-2">
                    <span className="truncate">
                      {u.isFiber
                        ? `Tx ${
                            u.txPowerDbm !== null
                              ? `${u.txPowerDbm > 0 ? '+' : ''}${u.txPowerDbm.toFixed(2)}`
                              : '--'
                          } / Rx ${
                            u.rxPowerDbm !== null ? u.rxPowerDbm.toFixed(2) : '--'
                          } dBm`
                        : 'Copper UTP'}
                    </span>
                    <span className="text-cyan-200 font-semibold shrink-0">
                      Len {u.lengthMeters > 0 ? `${u.lengthMeters}m` : 'Not Set'}
                      {u.lengthSource === 'optical-estimated' ? ' (Est)' : ''}
                    </span>
                  </div>

                  {/* Ping & TG-to-TG */}
                  <div className="pt-1.5 border-t border-[#221A4E] flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <span
                      className={
                        u.pingMs === null
                          ? 'text-rose-400'
                          : u.pingMs > 18
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      Ping {u.pingMs !== null ? `${u.pingMs}ms` : 'Timeout'} ({u.packetLossPct}%)
                    </span>
                    <span className={hasErr ? 'text-rose-400 font-semibold' : 'text-emerald-300'}>
                      {u.tgBoxes.length > 0
                        ? `TG -${u.totalTgLossDb.toFixed(2)}dB`
                        : 'Standby'}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#9E97C8] truncate" title={u.tgPathSummary}>
                    {u.tgPathSummary}
                  </div>
                </button>
              );
            })}
        </div>
      </div>
      </>
      )}
    </div>
  );
});
