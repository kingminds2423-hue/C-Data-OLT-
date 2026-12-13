import React, { useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  AlertTriangle,
  Compass,
  Crosshair,
  Eye,
  Filter,
  MapPin,
  Radio,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  CustomerProfile,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';

interface OnuPolarClusterChartProps {
  systemInfo?: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
}

type ColorMode = 'proximity' | 'optical-rx';

interface PlottedOnuPoint {
  onu: OnuDevice;
  ponPortId: string;
  clusterKey: string;
  clusterLabel: string;
  distanceKm: number;
  angleRad: number; // 0 rad = top (12 o'clock), clockwise
  x: number;
  y: number;
  isDistant: boolean;
  isWeakRx: boolean;
  customerName?: string;
}

interface DistantClusterSummary {
  clusterKey: string;
  clusterLabel: string;
  ponPortId: string;
  totalOnus: number;
  distantOnus: number;
  avgDistanceKm: number;
  maxDistanceKm: number;
  minDistanceKm: number;
  avgRxDbm: number | null;
  worstRxDbm: number | null;
  totalDownMbps: number;
  startAngleRad: number;
  endAngleRad: number;
  innerRadiusPx: number;
  outerRadiusPx: number;
  centroidAngleRad: number;
  centroidRadiusPx: number;
  points: PlottedOnuPoint[];
}

interface PonSectorMeta {
  ponPortId: string;
  label: string;
  startAngleRad: number;
  endAngleRad: number;
  midAngleRad: number;
  totalCount: number;
  distantCount: number;
  maxDistanceKm: number;
  color: string;
}

const PON_SECTOR_COLORS = [
  '#38BDF8', // sky-400
  '#34D399', // emerald-400
  '#A78BFA', // violet-400
  '#FBBF24', // amber-400
  '#F472B6', // pink-400
  '#2DD4BF', // teal-400
  '#FB923C', // orange-400
  '#818CF8', // indigo-400
];

const SVG_SIZE = 680;
const CENTER = SVG_SIZE / 2;
const MAX_RADIUS = 246;
const INNER_OLT_RADIUS = 30;

function normalizeAreaLabel(onu: OnuDevice): string {
  const raw =
    onu.fiberRoute?.primaryTjName?.trim() ||
    onu.fiberRoute?.feederArea?.trim() ||
    onu.location?.trim() ||
    'Unassigned Sector';
  return raw;
}

function deterministicUnitHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function polarToCartesian(cx: number, cy: number, r: number, angleClockwiseFromTopRad: number) {
  return {
    x: cx + r * Math.sin(angleClockwiseFromTopRad),
    y: cy - r * Math.cos(angleClockwiseFromTopRad),
  };
}

function extractPonSortOrder(id: string): number {
  const match = id.match(/(\d+)$/);
  return match ? Number(match[1]) : 999;
}

function getRxQualityColor(rxPowerDbm: number | null): string {
  if (rxPowerDbm === null || !Number.isFinite(rxPowerDbm)) return '#64748B';
  if (rxPowerDbm < -27) return '#F43F5E'; // critical
  if (rxPowerDbm < -24) return '#F59E0B'; // warning
  return '#10B981'; // healthy
}

export const OnuPolarClusterChart: React.FC<OnuPolarClusterChartProps> = ({
  systemInfo,
  ports,
  onus,
  customers = [],
  onInspectLine,
  onOpenAuditForOnu,
}) => {
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const [activeOnly, setActiveOnly] = useState(true);
  const [selectedPonFilter, setSelectedPonFilter] = useState<string>('ALL');
  const [colorMode, setColorMode] = useState<ColorMode>('proximity');
  const [selectedClusterKey, setSelectedClusterKey] = useState<string | null>(null);
  const [selectedOnuId, setSelectedOnuId] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{
    point: PlottedOnuPoint;
    clientX: number;
    clientY: number;
  } | null>(null);

  // Compute natural data bounds so threshold starts at a meaningful distance
  const distanceStats = useMemo(() => {
    const valid = onus
      .filter((o) => (activeOnly ? o.active !== false && o.status === 'Online' : true))
      .map((o) => (Number.isFinite(o.distanceKm) && o.distanceKm >= 0 ? o.distanceKm : 0));
    const maxKm = valid.length > 0 ? Math.max(...valid) : 2.0;
    const sorted = [...valid].sort((a, b) => a - b);
    const p75Km =
      sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.72))] : 1.5;
    const suggested = Math.max(0.5, Number(Math.min(Math.max(p75Km, 1.0), maxKm * 0.85 || 1.5).toFixed(1)));
    return {
      maxKm: Math.max(1.0, maxKm),
      suggestedThresholdKm: suggested,
    };
  }, [onus, activeOnly]);

  const [customThresholdKm, setCustomThresholdKm] = useState<number | null>(null);
  const thresholdKm = customThresholdKm ?? distanceStats.suggestedThresholdKm;

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    customers.forEach((c) => {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    });
    return map;
  }, [customers]);

  const ponPorts = useMemo(() => {
    const fromPorts = ports.filter((p) => p.group === 'PON');
    const portIds = new Set<string>(fromPorts.map((p) => p.id));
    onus.forEach((o) => {
      if (o.ponPortId) portIds.add(o.ponPortId);
    });
    return Array.from(portIds)
      .sort((a, b) => extractPonSortOrder(a) - extractPonSortOrder(b) || a.localeCompare(b))
      .map((id) => {
        const match = fromPorts.find((p) => p.id === id);
        return {
          id,
          label: match?.alias?.trim() || match?.label || id,
          slotPort: match?.slotPort || '',
        };
      });
  }, [ports, onus]);

  const filteredOnus = useMemo(() => {
    return onus.filter((o) => {
      if (activeOnly && (o.active === false || o.status !== 'Online')) {
        return false;
      }
      if (selectedPonFilter !== 'ALL' && o.ponPortId !== selectedPonFilter) {
        return false;
      }
      return true;
    });
  }, [onus, activeOnly, selectedPonFilter]);

  const polarModel = useMemo(() => {
    const rawDistances = filteredOnus.map((o) =>
      Number.isFinite(o.distanceKm) && o.distanceKm >= 0 ? o.distanceKm : 0
    );
    const maxDataKm = rawDistances.length > 0 ? Math.max(...rawDistances) : 2.0;
    const maxDomainKm = Math.max(
      1.0,
      thresholdKm * 1.15,
      Math.ceil(maxDataKm * 2) / 2
    );

    const radialScale = d3
      .scaleLinear()
      .domain([0, maxDomainKm])
      .range([INNER_OLT_RADIUS + 8, MAX_RADIUS]);

    // Build ring ticks cleanly via D3
    const rawTicks = radialScale.ticks(5).filter((t) => t > 0 && t <= maxDomainKm);
    const ringTicks =
      rawTicks.length >= 2
        ? rawTicks
        : [0.25, 0.5, 0.75, 1].map((f) => Number((maxDomainKm * f).toFixed(2)));

    // Active PON sectors to plot
    const visiblePons =
      selectedPonFilter === 'ALL'
        ? ponPorts
        : ponPorts.filter((p) => p.id === selectedPonFilter);
    const activePonList = visiblePons.length > 0 ? visiblePons : [{ id: 'PON1', label: 'PON1', slotPort: '' }];

    const sectorGapRad = activePonList.length > 1 ? 0.11 : 0;
    const totalGap = sectorGapRad * activePonList.length;
    const usableSpanRad = Math.PI * 2 - totalGap;
    const eachSpanRad = usableSpanRad / activePonList.length;

    const ponSectors: PonSectorMeta[] = [];
    const points: PlottedOnuPoint[] = [];
    const clusterGroupsMap = new Map<string, PlottedOnuPoint[]>();

    activePonList.forEach((pon, ponIdx) => {
      const startAngleRad = ponIdx * (eachSpanRad + sectorGapRad) + sectorGapRad / 2;
      const endAngleRad = startAngleRad + eachSpanRad;
      const midAngleRad = (startAngleRad + endAngleRad) / 2;
      const ponOnus = filteredOnus.filter((o) => o.ponPortId === pon.id);

      // Group ONUs inside PON sector by physical area / feeder / TJ so colocated clusters stay together
      const areaBuckets = new Map<string, OnuDevice[]>();
      ponOnus.forEach((onu) => {
        const area = normalizeAreaLabel(onu);
        const list = areaBuckets.get(area) || [];
        list.push(onu);
        areaBuckets.set(area, list);
      });

      const sortedAreas = Array.from(areaBuckets.entries()).sort((a, b) => {
        const avgA =
          a[1].reduce((s, o) => s + (Number.isFinite(o.distanceKm) ? o.distanceKm : 0), 0) /
          a[1].length;
        const avgB =
          b[1].reduce((s, o) => s + (Number.isFinite(o.distanceKm) ? o.distanceKm : 0), 0) /
          b[1].length;
        return avgB - avgA || a[0].localeCompare(b[0]);
      });

      const innerPadRad = Math.min(0.06, eachSpanRad * 0.08);
      const drawableSpan = Math.max(0.08, eachSpanRad - innerPadRad * 2);
      const totalInPon = Math.max(1, ponOnus.length);
      let cursorAngle = startAngleRad + innerPadRad;

      sortedAreas.forEach(([areaLabel, groupOnus]) => {
        const groupShare = groupOnus.length / totalInPon;
        const groupSpan = Math.max(0.04, drawableSpan * groupShare);
        const sortedGroup = [...groupOnus].sort(
          (a, b) => a.distanceKm - b.distanceKm || a.onuIndex - b.onuIndex
        );

        const clusterKey = `${pon.id}::${areaLabel}`;

        sortedGroup.forEach((onu, idx) => {
          const dist = Number.isFinite(onu.distanceKm) && onu.distanceKm >= 0 ? onu.distanceKm : 0;
          const frac =
            sortedGroup.length === 1
              ? 0.5
              : 0.14 + (idx / Math.max(1, sortedGroup.length - 1)) * 0.72;
          const microJitter = (deterministicUnitHash(onu.id || onu.mac) - 0.5) * 0.035;
          const angleRad = Math.min(
            endAngleRad - innerPadRad * 0.5,
            Math.max(
              startAngleRad + innerPadRad * 0.5,
              cursorAngle + frac * groupSpan + microJitter
            )
          );
          const r = radialScale(Math.min(dist, maxDomainKm));
          const coords = polarToCartesian(CENTER, CENTER, r, angleRad);
          const isDistant = dist >= thresholdKm;
          const isWeakRx = onu.rxPowerDbm !== null && onu.rxPowerDbm < -25.5;
          const customer = customerByOnuId.get(onu.id);

          const plotted: PlottedOnuPoint = {
            onu,
            ponPortId: pon.id,
            clusterKey,
            clusterLabel: areaLabel,
            distanceKm: dist,
            angleRad,
            x: coords.x,
            y: coords.y,
            isDistant,
            isWeakRx,
            customerName: customer?.fullName,
          };

          points.push(plotted);
          const existing = clusterGroupsMap.get(clusterKey) || [];
          existing.push(plotted);
          clusterGroupsMap.set(clusterKey, existing);
        });

        cursorAngle += groupSpan;
      });

      const ponMaxDist =
        ponOnus.length > 0
          ? Math.max(...ponOnus.map((o) => (Number.isFinite(o.distanceKm) ? o.distanceKm : 0)))
          : 0;
      const ponDistantCount = ponOnus.filter(
        (o) => (Number.isFinite(o.distanceKm) ? o.distanceKm : 0) >= thresholdKm
      ).length;

      ponSectors.push({
        ponPortId: pon.id,
        label: pon.label,
        startAngleRad,
        endAngleRad,
        midAngleRad,
        totalCount: ponOnus.length,
        distantCount: ponDistantCount,
        maxDistanceKm: ponMaxDist,
        color: PON_SECTOR_COLORS[ponIdx % PON_SECTOR_COLORS.length],
      });
    });

    // Summarize distant physical clusters (>= thresholdKm)
    const distantClusters: DistantClusterSummary[] = [];
    clusterGroupsMap.forEach((clusterPts, clusterKey) => {
      const distantPts = clusterPts.filter((p) => p.isDistant);
      if (distantPts.length === 0) return;

      const distances = distantPts.map((p) => p.distanceKm);
      const avgDist = distances.reduce((s, d) => s + d, 0) / distances.length;
      const maxDist = Math.max(...distances);
      const minDist = Math.min(...distances);

      const rxValues = distantPts
        .map((p) => p.onu.rxPowerDbm)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const avgRx = rxValues.length > 0 ? rxValues.reduce((s, v) => s + v, 0) / rxValues.length : null;
      const worstRx = rxValues.length > 0 ? Math.min(...rxValues) : null;

      const totalDown = distantPts.reduce((s, p) => s + (p.onu.rxMbps || 0), 0);
      const angles = distantPts.map((p) => p.angleRad);
      const radii = distantPts.map((p) => radialScale(Math.min(p.distanceKm, maxDomainKm)));

      const padAngle = 0.055;
      const startAngleRad = Math.min(...angles) - padAngle;
      const endAngleRad = Math.max(...angles) + padAngle;
      const innerRadiusPx = Math.max(radialScale(thresholdKm), Math.min(...radii) - 10);
      const outerRadiusPx = Math.min(MAX_RADIUS + 8, Math.max(...radii) + 10);

      distantClusters.push({
        clusterKey,
        clusterLabel: clusterPts[0].clusterLabel,
        ponPortId: clusterPts[0].ponPortId,
        totalOnus: clusterPts.length,
        distantOnus: distantPts.length,
        avgDistanceKm: avgDist,
        maxDistanceKm: maxDist,
        minDistanceKm: minDist,
        avgRxDbm: avgRx,
        worstRxDbm: worstRx,
        totalDownMbps: totalDown,
        startAngleRad,
        endAngleRad,
        innerRadiusPx,
        outerRadiusPx,
        centroidAngleRad: (startAngleRad + endAngleRad) / 2,
        centroidRadiusPx: (innerRadiusPx + outerRadiusPx) / 2,
        points: distantPts,
      });
    });

    distantClusters.sort(
      (a, b) =>
        b.maxDistanceKm - a.maxDistanceKm ||
        b.distantOnus - a.distantOnus ||
        b.avgDistanceKm - a.avgDistanceKm
    );

    const thresholdRadiusPx = radialScale(Math.min(thresholdKm, maxDomainKm));
    const distantAnnulusPath =
      thresholdRadiusPx < MAX_RADIUS
        ? d3.arc()({
            innerRadius: thresholdRadiusPx,
            outerRadius: MAX_RADIUS,
            startAngle: 0,
            endAngle: Math.PI * 2,
          })
        : null;

    const distantCount = points.filter((p) => p.isDistant).length;
    const avgDistanceKm =
      points.length > 0
        ? points.reduce((s, p) => s + p.distanceKm, 0) / points.length
        : 0;
    const maxPlottedKm =
      points.length > 0 ? Math.max(...points.map((p) => p.distanceKm)) : 0;

    return {
      maxDomainKm,
      radialScale,
      ringTicks,
      thresholdRadiusPx,
      distantAnnulusPath,
      ponSectors,
      points,
      distantClusters,
      distantCount,
      avgDistanceKm,
      maxPlottedKm,
    };
  }, [filteredOnus, ponPorts, selectedPonFilter, thresholdKm, customerByOnuId]);

  const selectedOnuPoint = useMemo(() => {
    if (!selectedOnuId) return null;
    return polarModel.points.find((p) => p.onu.id === selectedOnuId) || null;
  }, [polarModel.points, selectedOnuId]);

  const selectedCluster = useMemo(() => {
    if (!selectedClusterKey) return null;
    return (
      polarModel.distantClusters.find((c) => c.clusterKey === selectedClusterKey) || null
    );
  }, [polarModel.distantClusters, selectedClusterKey]);

  const handlePointMouseMove = (
    e: React.MouseEvent<SVGCircleElement>,
    point: PlottedOnuPoint
  ) => {
    if (!chartContainerRef.current) return;
    const rect = chartContainerRef.current.getBoundingClientRect();
    setHoveredInfo({
      point,
      clientX: e.clientX - rect.left,
      clientY: e.clientY - rect.top,
    });
  };

  const tooltipPosition = useMemo(() => {
    if (!hoveredInfo || !chartContainerRef.current) return { left: 0, top: 0 };
    const rect = chartContainerRef.current.getBoundingClientRect();
    const tooltipW = 248;
    const tooltipH = 156;
    const left = Math.min(
      Math.max(12, hoveredInfo.clientX + 14),
      Math.max(12, rect.width - tooltipW - 12)
    );
    const top = Math.min(
      Math.max(12, hoveredInfo.clientY - 24),
      Math.max(12, rect.height - tooltipH - 12)
    );
    return { left, top };
  }, [hoveredInfo]);

  const sliderMax = Math.max(4, Math.ceil(distanceStats.maxKm + 0.5));

  return (
    <div className="space-y-4">
      {/* Control Header & Metrics Strip */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#110C2E] border border-[#2C2366] flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                OLT Polar Distance Radar &amp; Distant Cluster Analysis
              </h2>
              <p className="text-xs text-[#9E97C8] truncate">
                Plots {activeOnly ? 'active online' : 'all'} ONUs radially by fiber distanceKm from OLT ({systemInfo?.hostname || 'Core OLT'}) grouped by PON sector &amp; physical area.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeOnly
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-[#110C2E] border-[#2C2366] text-[#C4BEE8] hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{activeOnly ? 'Active ONUs Only' : 'All ONUs (Inc. Offline)'}</span>
            </button>

            <div className="inline-flex items-center rounded-lg bg-[#110C2E] border border-[#2C2366] p-0.5">
              <button
                type="button"
                onClick={() => setColorMode('proximity')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorMode === 'proximity'
                    ? 'bg-[#2A2166] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                Distance Clusters
              </button>
              <button
                type="button"
                onClick={() => setColorMode('optical-rx')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  colorMode === 'optical-rx'
                    ? 'bg-[#2A2166] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                RX Optical Health
              </button>
            </div>

            {(selectedClusterKey || selectedOnuId || selectedPonFilter !== 'ALL' || customThresholdKm !== null) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedClusterKey(null);
                  setSelectedOnuId(null);
                  setSelectedPonFilter('ALL');
                  setCustomThresholdKm(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#110C2E] border border-[#2C2366] text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter & Threshold Bar + Inline Unboxed KPI Readouts */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#2C2366]/80">
          <div className="flex flex-wrap items-center gap-4">
            {/* PON Selector */}
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#9E97C8]" />
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#110C2E] border border-[#2C2366]">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPonFilter('ALL');
                    setSelectedClusterKey(null);
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedPonFilter === 'ALL'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  ALL
                </button>
                {ponPorts.map((pon) => (
                  <button
                    key={pon.id}
                    type="button"
                    onClick={() => {
                      setSelectedPonFilter(pon.id);
                      setSelectedClusterKey(null);
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedPonFilter === pon.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-[#9E97C8] hover:text-white'
                    }`}
                  >
                    {pon.id}
                  </button>
                ))}
              </div>
            </div>

            {/* Distant Cluster Threshold Slider */}
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <label
                htmlFor="polar-distance-threshold"
                className="text-xs text-[#C4BEE8] whitespace-nowrap"
              >
                Distant Cutoff:
              </label>
              <input
                id="polar-distance-threshold"
                type="range"
                min={0.3}
                max={sliderMax}
                step={0.1}
                value={thresholdKm}
                onChange={(e) => {
                  setCustomThresholdKm(Number(e.target.value));
                  setSelectedClusterKey(null);
                }}
                className="w-28 accent-amber-400 cursor-pointer"
              />
              <span className="text-xs font-mono font-semibold text-amber-300 tabular-nums min-w-[56px]">
                &ge; {thresholdKm.toFixed(1)} km
              </span>
            </div>
          </div>

          {/* Unboxed KPI Strip with vertical dividers */}
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9E97C8]">Plotted ONUs</div>
              <div className="text-sm font-mono font-semibold text-white tabular-nums">
                {polarModel.points.length}
              </div>
            </div>
            <div className="h-6 w-px bg-[#2C2366]" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9E97C8]">Distant ONUs</div>
              <div className="text-sm font-mono font-semibold text-amber-300 tabular-nums">
                {polarModel.distantCount}{' '}
                <span className="text-[11px] text-[#9E97C8]">
                  (
                  {polarModel.points.length > 0
                    ? Math.round((polarModel.distantCount / polarModel.points.length) * 100)
                    : 0}
                  %)
                </span>
              </div>
            </div>
            <div className="h-6 w-px bg-[#2C2366]" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9E97C8]">Distant Clusters</div>
              <div className="text-sm font-mono font-semibold text-rose-300 tabular-nums">
                {polarModel.distantClusters.length}
              </div>
            </div>
            <div className="h-6 w-px bg-[#2C2366]" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#9E97C8]">Avg / Max Span</div>
              <div className="text-sm font-mono font-semibold text-cyan-300 tabular-nums">
                {polarModel.avgDistanceKm.toFixed(2)} / {polarModel.maxPlottedKm.toFixed(2)} km
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Polar Plot (Left) + Distant Clusters & Inspector (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Polar Visualization Canvas */}
        <div
          ref={chartContainerRef}
          className="xl:col-span-7 relative rounded-xl bg-[#0E092B] border border-[#2C2366] p-3 overflow-hidden"
        >
          {polarModel.points.length === 0 ? (
            <div className="h-[460px] flex flex-col items-center justify-center text-center px-6 space-y-3">
              <Compass className="w-10 h-10 text-[#6F67A8]" />
              <div className="text-sm font-semibold text-white">
                No {activeOnly ? 'active online ' : ''}ONUs match the current filter
              </div>
              <p className="text-xs text-[#9E97C8] max-w-sm">
                Switch back to all PON ports or include offline ONUs to inspect full radial distance distribution.
              </p>
              {activeOnly && (
                <button
                  type="button"
                  onClick={() => setActiveOnly(false)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#2A2166] hover:bg-[#372C85] text-white transition-colors cursor-pointer"
                >
                  Include Offline ONUs
                </button>
              )}
            </div>
          ) : (
            <div className="w-full flex flex-col items-center">
              <svg
                viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
                className="w-full max-w-[660px] h-auto select-none"
                role="img"
                aria-label="Polar distance cluster chart of active ONUs relative to OLT"
              >
                <defs>
                  <radialGradient id="oltCoreGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#22D3EE" stopOpacity="0" />
                  </radialGradient>
                </defs>

                {/* Subtle Distant Outer Zone Band (>= thresholdKm) */}
                {polarModel.distantAnnulusPath && (
                  <path
                    d={polarModel.distantAnnulusPath}
                    transform={`translate(${CENTER}, ${CENTER})`}
                    fill="#F59E0B"
                    fillOpacity={0.07}
                  />
                )}

                {/* Distant Cluster Sector Highlight Arcs */}
                {polarModel.distantClusters.map((cluster) => {
                  const isHighlighted =
                    selectedClusterKey === null || selectedClusterKey === cluster.clusterKey;
                  const arcGen = d3
                    .arc<DistantClusterSummary>()
                    .innerRadius(cluster.innerRadiusPx)
                    .outerRadius(cluster.outerRadiusPx)
                    .startAngle(cluster.startAngleRad)
                    .endAngle(cluster.endAngleRad)
                    .cornerRadius(8);
                  const dPath = arcGen(cluster);
                  if (!dPath) return null;
                  const isSelected = selectedClusterKey === cluster.clusterKey;
                  return (
                    <path
                      key={cluster.clusterKey}
                      d={dPath}
                      transform={`translate(${CENTER}, ${CENTER})`}
                      fill={isSelected ? '#FB7185' : '#F59E0B'}
                      fillOpacity={isSelected ? 0.22 : isHighlighted ? 0.11 : 0.03}
                      stroke={isSelected ? '#FB7185' : '#F59E0B'}
                      strokeOpacity={isSelected ? 0.85 : isHighlighted ? 0.45 : 0.12}
                      strokeWidth={isSelected ? 1.6 : 1}
                      strokeDasharray={isSelected ? undefined : '4 3'}
                      className="cursor-pointer transition-opacity"
                      onClick={() =>
                        setSelectedClusterKey((prev) =>
                          prev === cluster.clusterKey ? null : cluster.clusterKey
                        )
                      }
                    />
                  );
                })}

                {/* Concentric Distance Rings */}
                {polarModel.ringTicks.map((tickKm) => {
                  const r = polarModel.radialScale(tickKm);
                  const labelPos = polarToCartesian(CENTER, CENTER, r, 0.24);
                  return (
                    <g key={`ring-${tickKm}`}>
                      <circle
                        cx={CENTER}
                        cy={CENTER}
                        r={r}
                        fill="none"
                        stroke="#2C2366"
                        strokeWidth={1}
                        strokeDasharray="3 4"
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y - 3}
                        fill="#8F87BD"
                        fontSize={10}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        textAnchor="start"
                      >
                        {tickKm.toFixed(1)}km
                      </text>
                    </g>
                  );
                })}

                {/* Outer Boundary Ring */}
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={MAX_RADIUS}
                  fill="none"
                  stroke="#3E338A"
                  strokeWidth={1.2}
                />

                {/* Distant Cutoff Threshold Ring */}
                {polarModel.thresholdRadiusPx <= MAX_RADIUS && (
                  <g>
                    <circle
                      cx={CENTER}
                      cy={CENTER}
                      r={polarModel.thresholdRadiusPx}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                      strokeOpacity={0.85}
                    />
                    {(() => {
                      const lbl = polarToCartesian(
                        CENTER,
                        CENTER,
                        polarModel.thresholdRadiusPx,
                        Math.PI * 1.18
                      );
                      return (
                        <text
                          x={lbl.x}
                          y={lbl.y + 12}
                          fill="#FBBF24"
                          fontSize={10}
                          fontWeight={600}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          textAnchor="middle"
                        >
                          Distant Cutoff {thresholdKm.toFixed(1)}km
                        </text>
                      );
                    })()}
                  </g>
                )}

                {/* PON Angular Sector Dividers & Perimeter Labels */}
                {polarModel.ponSectors.map((sector) => {
                  const innerStart = polarToCartesian(
                    CENTER,
                    CENTER,
                    INNER_OLT_RADIUS + 4,
                    sector.startAngleRad
                  );
                  const outerStart = polarToCartesian(
                    CENTER,
                    CENTER,
                    MAX_RADIUS + 8,
                    sector.startAngleRad
                  );
                  const innerEnd = polarToCartesian(
                    CENTER,
                    CENTER,
                    INNER_OLT_RADIUS + 4,
                    sector.endAngleRad
                  );
                  const outerEnd = polarToCartesian(
                    CENTER,
                    CENTER,
                    MAX_RADIUS + 8,
                    sector.endAngleRad
                  );
                  const labelPos = polarToCartesian(
                    CENTER,
                    CENTER,
                    MAX_RADIUS + 34,
                    sector.midAngleRad
                  );

                  return (
                    <g key={sector.ponPortId}>
                      <line
                        x1={innerStart.x}
                        y1={innerStart.y}
                        x2={outerStart.x}
                        y2={outerStart.y}
                        stroke="#2C2366"
                        strokeWidth={1}
                      />
                      <line
                        x1={innerEnd.x}
                        y1={innerEnd.y}
                        x2={outerEnd.x}
                        y2={outerEnd.y}
                        stroke="#2C2366"
                        strokeWidth={1}
                      />
                      <g
                        className="cursor-pointer"
                        onClick={() =>
                          setSelectedPonFilter((prev) =>
                            prev === sector.ponPortId ? 'ALL' : sector.ponPortId
                          )
                        }
                      >
                        <text
                          x={labelPos.x}
                          y={labelPos.y - 2}
                          fill={sector.color}
                          fontSize={12}
                          fontWeight={700}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          textAnchor="middle"
                        >
                          {sector.label}
                        </text>
                        <text
                          x={labelPos.x}
                          y={labelPos.y + 12}
                          fill="#9E97C8"
                          fontSize={10}
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          textAnchor="middle"
                        >
                          {sector.totalCount} ONU{sector.distantCount > 0 ? ` · ${sector.distantCount} far` : ''}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* Callout Badges for Top Distant Clusters */}
                {polarModel.distantClusters.slice(0, 6).map((cluster, idx) => {
                  const anchor = polarToCartesian(
                    CENTER,
                    CENTER,
                    cluster.outerRadiusPx + 6,
                    cluster.centroidAngleRad
                  );
                  const labelPos = polarToCartesian(
                    CENTER,
                    CENTER,
                    Math.min(MAX_RADIUS + 20, cluster.outerRadiusPx + 18 + (idx % 2) * 8),
                    cluster.centroidAngleRad
                  );
                  const isDimmed =
                    selectedClusterKey !== null && selectedClusterKey !== cluster.clusterKey;
                  const shortName =
                    cluster.clusterLabel.length > 15
                      ? `${cluster.clusterLabel.slice(0, 14)}…`
                      : cluster.clusterLabel;
                  return (
                    <g
                      key={`badge-${cluster.clusterKey}`}
                      opacity={isDimmed ? 0.28 : 1}
                      className="cursor-pointer"
                      onClick={() =>
                        setSelectedClusterKey((prev) =>
                          prev === cluster.clusterKey ? null : cluster.clusterKey
                        )
                      }
                    >
                      <line
                        x1={anchor.x}
                        y1={anchor.y}
                        x2={labelPos.x}
                        y2={labelPos.y}
                        stroke="#F59E0B"
                        strokeOpacity={0.55}
                        strokeWidth={1}
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        fill="#FDE68A"
                        fontSize={10}
                        fontWeight={600}
                        textAnchor={labelPos.x >= CENTER ? 'start' : 'end'}
                      >
                        {shortName} ({cluster.distantOnus} · {cluster.maxDistanceKm.toFixed(1)}km)
                      </text>
                    </g>
                  );
                })}

                {/* ONU Data Points */}
                {polarModel.points.map((point) => {
                  const isSelectedOnu = selectedOnuId === point.onu.id;
                  const isInSelectedCluster =
                    selectedClusterKey === null || selectedClusterKey === point.clusterKey;
                  const isHovered = hoveredInfo?.point.onu.id === point.onu.id;

                  const fill =
                    colorMode === 'proximity'
                      ? point.isDistant
                        ? point.distanceKm >= thresholdKm * 1.35
                          ? '#FB7185' // extra distant cluster
                          : '#F59E0B' // distant cluster
                        : '#22D3EE' // normal range
                      : getRxQualityColor(point.onu.rxPowerDbm);

                  const radius = isSelectedOnu || isHovered ? 7 : point.isDistant ? 5.2 : 4.2;
                  const opacity = !isInSelectedCluster ? 0.16 : point.onu.status === 'Online' ? 0.94 : 0.55;

                  return (
                    <g key={point.onu.id}>
                      {(point.isDistant || isSelectedOnu) && isInSelectedCluster && (
                        <circle
                          cx={point.x}
                          cy={point.y}
                          r={radius + 4}
                          fill={fill}
                          fillOpacity={isSelectedOnu ? 0.3 : 0.14}
                          pointerEvents="none"
                        />
                      )}
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={radius}
                        fill={fill}
                        fillOpacity={opacity}
                        stroke={isSelectedOnu ? '#FFFFFF' : '#09061A'}
                        strokeWidth={isSelectedOnu ? 2 : 1.1}
                        className="cursor-pointer transition-all"
                        onMouseEnter={(e) => handlePointMouseMove(e, point)}
                        onMouseMove={(e) => handlePointMouseMove(e, point)}
                        onMouseLeave={() => setHoveredInfo(null)}
                        onClick={() => {
                          setSelectedOnuId(point.onu.id);
                          if (point.isDistant) {
                            setSelectedClusterKey(point.clusterKey);
                          }
                        }}
                      />
                    </g>
                  );
                })}

                {/* Center OLT Core Hub */}
                <circle cx={CENTER} cy={CENTER} r={INNER_OLT_RADIUS + 14} fill="url(#oltCoreGlow)" />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={INNER_OLT_RADIUS}
                  fill="#181242"
                  stroke="#22D3EE"
                  strokeWidth={2}
                />
                <text
                  x={CENTER}
                  y={CENTER - 3}
                  fill="#FFFFFF"
                  fontSize={11}
                  fontWeight={700}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  textAnchor="middle"
                >
                  OLT
                </text>
                <text
                  x={CENTER}
                  y={CENTER + 11}
                  fill="#67E8F9"
                  fontSize={9}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  textAnchor="middle"
                >
                  0.0 km
                </text>
              </svg>

              {/* Compact Legend Row */}
              <div className="w-full flex flex-wrap items-center justify-center gap-4 pt-2 border-t border-[#211A52] text-[11px] text-[#B8B1DF]">
                {colorMode === 'proximity' ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
                      Near OLT (&lt; {thresholdKm.toFixed(1)} km)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                      Distant (&ge; {thresholdKm.toFixed(1)} km)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                      Extreme Span (&ge; {(thresholdKm * 1.35).toFixed(1)} km)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      Healthy RX (&ge; -24 dBm)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      Marginal (-24 to -27 dBm)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                      Critical (&lt; -27 dBm)
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Floating Real-Time Hover Tooltip */}
          {hoveredInfo && (
            <div
              style={{ left: tooltipPosition.left, top: tooltipPosition.top }}
              className="pointer-events-none absolute z-30 w-[248px] rounded-lg bg-[#140E38]/95 border border-[#423696] px-3 py-2.5 shadow-2xl backdrop-blur-sm text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">
                    {hoveredInfo.point.customerName || hoveredInfo.point.onu.name}
                  </div>
                  <div className="text-[11px] font-mono text-cyan-300">
                    {hoveredInfo.point.ponPortId} · ONU #{hoveredInfo.point.onu.onuIndex}
                  </div>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 tabular-nums ${
                    hoveredInfo.point.isDistant
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'bg-cyan-500/20 text-cyan-200'
                  }`}
                >
                  {hoveredInfo.point.distanceKm.toFixed(2)} km
                </span>
              </div>

              <div className="mt-2 pt-2 border-t border-[#2C2366] space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9E97C8]">Area / TJ:</span>
                  <span className="text-white truncate max-w-[140px]">
                    {hoveredInfo.point.clusterLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9E97C8]">RX Power:</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      hoveredInfo.point.onu.rxPowerDbm !== null &&
                      hoveredInfo.point.onu.rxPowerDbm < -27
                        ? 'text-rose-300'
                        : hoveredInfo.point.onu.rxPowerDbm !== null &&
                          hoveredInfo.point.onu.rxPowerDbm < -24
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {hoveredInfo.point.onu.rxPowerDbm !== null
                      ? `${hoveredInfo.point.onu.rxPowerDbm.toFixed(2)} dBm`
                      : 'N/A'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9E97C8]">Live Rate:</span>
                  <span className="font-mono text-[#D5D0F2] tabular-nums">
                    {hoveredInfo.point.onu.rxMbps.toFixed(1)}↓ / {hoveredInfo.point.onu.txMbps.toFixed(1)}↑ Mbps
                  </span>
                </div>
                {hoveredInfo.point.onu.fiberRoute?.splitterName && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9E97C8]">Splitter:</span>
                    <span className="text-[#D5D0F2] truncate max-w-[140px]">
                      {hoveredInfo.point.onu.fiberRoute.splitterName}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Side Panel: Distant Clusters & Selected ONU Inspector */}
        <div className="xl:col-span-5 space-y-4">
          {/* Selected ONU Quick Inspector (when user clicks a point) */}
          {selectedOnuPoint && (
            <div className="rounded-xl bg-[#181242] border border-[#3E338A] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-cyan-300 font-semibold">
                    Selected Polar Node
                  </div>
                  <h3 className="text-sm font-semibold text-white truncate">
                    {selectedOnuPoint.customerName || selectedOnuPoint.onu.name}
                  </h3>
                  <div className="text-xs font-mono text-[#9E97C8]">
                    {selectedOnuPoint.ponPortId} · ONU #{selectedOnuPoint.onu.onuIndex} · {selectedOnuPoint.onu.mac}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOnuId(null)}
                  className="text-xs text-[#9E97C8] hover:text-white px-2 py-1 rounded bg-[#110C2E] border border-[#2C2366] cursor-pointer"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-2.5 py-2">
                  <div className="text-[10px] text-[#9E97C8]">Distance</div>
                  <div className="font-mono font-semibold text-amber-300 tabular-nums">
                    {selectedOnuPoint.distanceKm.toFixed(2)} km
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-2.5 py-2">
                  <div className="text-[10px] text-[#9E97C8]">RX Power</div>
                  <div className="font-mono font-semibold text-emerald-300 tabular-nums">
                    {selectedOnuPoint.onu.rxPowerDbm !== null
                      ? `${selectedOnuPoint.onu.rxPowerDbm.toFixed(2)} dBm`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-2.5 py-2">
                  <div className="text-[10px] text-[#9E97C8]">Cluster Area</div>
                  <div className="text-white truncate font-medium" title={selectedOnuPoint.clusterLabel}>
                    {selectedOnuPoint.clusterLabel}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onInspectLine && (
                  <button
                    type="button"
                    onClick={() => onInspectLine(selectedOnuPoint.onu)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Inspect Optical Line</span>
                  </button>
                )}
                {onOpenAuditForOnu && (
                  <button
                    type="button"
                    onClick={() => onOpenAuditForOnu(selectedOnuPoint.onu.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#2A2166] hover:bg-[#382D85] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Activity className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Open Fiber Audit</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Identified Distant Clusters Panel */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-amber-300" />
                <h3 className="text-sm font-semibold text-white">
                  Physically Distant Clusters (&ge; {thresholdKm.toFixed(1)} km)
                </h3>
              </div>
              {selectedClusterKey && (
                <button
                  type="button"
                  onClick={() => setSelectedClusterKey(null)}
                  className="text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  Show All Clusters
                </button>
              )}
            </div>

            {polarModel.distantClusters.length === 0 ? (
              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-4 py-6 text-center space-y-1.5">
                <div className="text-xs font-medium text-white">
                  No ONU clusters exceed {thresholdKm.toFixed(1)} km
                </div>
                <p className="text-[11px] text-[#9E97C8]">
                  Lower the Distant Cutoff slider above to inspect outer edge branches.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {polarModel.distantClusters.map((cluster) => {
                  const isSelected = selectedClusterKey === cluster.clusterKey;
                  const hasWeakAvg = cluster.avgRxDbm !== null && cluster.avgRxDbm < -25;
                  return (
                    <button
                      key={cluster.clusterKey}
                      type="button"
                      onClick={() =>
                        setSelectedClusterKey((prev) =>
                          prev === cluster.clusterKey ? null : cluster.clusterKey
                        )
                      }
                      className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#251D5E] border-amber-400/70'
                          : 'bg-[#110C2E] border-[#28205C] hover:border-[#473B9E]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-[#231B59] text-cyan-300 text-[10px] font-mono font-bold shrink-0">
                            {cluster.ponPortId}
                          </span>
                          <span className="text-xs font-semibold text-white truncate">
                            {cluster.clusterLabel}
                          </span>
                        </div>
                        <span className="text-xs font-mono font-semibold text-amber-300 tabular-nums shrink-0">
                          {cluster.distantOnus} ONU{cluster.distantOnus > 1 ? 's' : ''}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#B4AEDB]">
                        <span>
                          Span: {cluster.minDistanceKm.toFixed(1)}–{cluster.maxDistanceKm.toFixed(2)} km (avg{' '}
                          {cluster.avgDistanceKm.toFixed(2)})
                        </span>
                        <span className={hasWeakAvg ? 'text-rose-300' : 'text-emerald-300'}>
                          Avg RX:{' '}
                          {cluster.avgRxDbm !== null ? `${cluster.avgRxDbm.toFixed(1)} dBm` : 'N/A'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Expanded ONUs inside selected cluster */}
            {selectedCluster && (
              <div className="pt-3 border-t border-[#2C2366] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-200 flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5" />
                    {selectedCluster.clusterLabel} ({selectedCluster.ponPortId})
                  </span>
                  <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                    {selectedCluster.totalDownMbps.toFixed(1)} Mbps total ↓
                  </span>
                </div>
                <div className="space-y-1 max-h-[180px] overflow-y-auto pr-1">
                  {selectedCluster.points
                    .slice()
                    .sort((a, b) => b.distanceKm - a.distanceKm)
                    .map((pt) => (
                      <div
                        key={pt.onu.id}
                        className="flex items-center justify-between gap-2 rounded-md bg-[#110C2E] border border-[#241D54] px-2.5 py-1.5 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedOnuId(pt.onu.id)}
                          className="text-left min-w-0 flex-1 hover:text-cyan-200 text-white truncate cursor-pointer"
                        >
                          <span className="font-mono text-[#9E97C8] mr-1.5">#{pt.onu.onuIndex}</span>
                          {pt.customerName || pt.onu.name}
                        </button>
                        <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
                          <span className="text-amber-300">{pt.distanceKm.toFixed(2)}km</span>
                          <span
                            className={
                              pt.onu.rxPowerDbm !== null && pt.onu.rxPowerDbm < -26
                                ? 'text-rose-300'
                                : 'text-emerald-300'
                            }
                          >
                            {pt.onu.rxPowerDbm !== null ? `${pt.onu.rxPowerDbm.toFixed(1)}dBm` : '—'}
                          </span>
                          {onInspectLine && (
                            <button
                              type="button"
                              onClick={() => onInspectLine(pt.onu)}
                              className="text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Quick Attention Notice when distant clusters also show weak RX */}
            {polarModel.distantClusters.some((c) => c.worstRxDbm !== null && c.worstRxDbm < -27) && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 flex items-start gap-2 text-[11px] text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>
                  One or more distant clusters show RX power below -27 dBm, indicating high link attenuation or distant splitter loss.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
