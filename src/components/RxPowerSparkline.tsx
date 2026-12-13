import React, { useId, useMemo, useState } from 'react';
import { area as d3Area, curveMonotoneX, line as d3Line, scaleLinear } from 'd3';

export interface RxSparklinePoint {
  time: string;
  rxPowerDbm: number | null;
  txPowerDbm?: number | null;
}

interface RxPowerSparklineProps {
  portId: string;
  isUp: boolean;
  series: RxSparklinePoint[];
  fallbackRxDbm?: number | null;
  fallbackTxDbm?: number | null;
  minRxThresholdDbm?: number;
  minTxThresholdDbm?: number;
  compact?: boolean;
  label?: string;
  isLive?: boolean;
}

type DegradationState = 'stable' | 'degrading' | 'critical' | 'offline';
type TxHealthState = 'healthy' | 'warning' | 'critical' | 'offline';

interface AlignedOpticalPoint {
  time: string;
  rxDbm: number | null;
  txDbm: number | null;
}

export const RxPowerSparkline: React.FC<RxPowerSparklineProps> = ({
  portId,
  isUp,
  series,
  fallbackRxDbm = null,
  fallbackTxDbm = null,
  minRxThresholdDbm = -25,
  minTxThresholdDbm,
  compact = false,
  label = '30m RX / TX Trend',
  isLive = false,
}) => {
  const reactId = useId();
  const safeId = useMemo(
    () => `rx-spark-${portId.replace(/[^a-zA-Z0-9_-]/g, '')}-${reactId.replace(/:/g, '')}`,
    [portId, reactId]
  );
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const analysis = useMemo(() => {
    const normalizedSeries: AlignedOpticalPoint[] = series
      .map((pt) => {
        const rx =
          pt.rxPowerDbm !== null && pt.rxPowerDbm !== undefined && Number.isFinite(pt.rxPowerDbm)
            ? Number(pt.rxPowerDbm.toFixed(2))
            : null;
        const tx =
          pt.txPowerDbm !== null && pt.txPowerDbm !== undefined && Number.isFinite(pt.txPowerDbm)
            ? Number(pt.txPowerDbm.toFixed(2))
            : null;
        return { time: pt.time, rxDbm: rx, txDbm: tx };
      })
      .filter((pt) => pt.rxDbm !== null || pt.txDbm !== null);

    let timeline = normalizedSeries;

    const validFallbackRx =
      isUp && fallbackRxDbm !== null && Number.isFinite(fallbackRxDbm)
        ? Number(fallbackRxDbm.toFixed(2))
        : null;
    const validFallbackTx =
      isUp && fallbackTxDbm !== null && Number.isFinite(fallbackTxDbm)
        ? Number(fallbackTxDbm.toFixed(2))
        : null;

    if (isUp && timeline.length === 0 && (validFallbackRx !== null || validFallbackTx !== null)) {
      timeline = [
        { time: '-30m', rxDbm: validFallbackRx, txDbm: validFallbackTx },
        { time: 'Now', rxDbm: validFallbackRx, txDbm: validFallbackTx },
      ];
    } else if (isUp && timeline.length === 1) {
      timeline = [
        {
          time: '-30m',
          rxDbm: timeline[0].rxDbm ?? validFallbackRx,
          txDbm: timeline[0].txDbm ?? validFallbackTx,
        },
        {
          time: timeline[0].time,
          rxDbm: timeline[0].rxDbm ?? validFallbackRx,
          txDbm: timeline[0].txDbm ?? validFallbackTx,
        },
      ];
    } else if (isUp && timeline.length >= 2) {
      const hasAnyTx = timeline.some((pt) => pt.txDbm !== null);
      const hasAnyRx = timeline.some((pt) => pt.rxDbm !== null);
      if ((!hasAnyTx && validFallbackTx !== null) || (!hasAnyRx && validFallbackRx !== null)) {
        timeline = timeline.map((pt) => ({
          ...pt,
          rxDbm: hasAnyRx ? pt.rxDbm : validFallbackRx,
          txDbm: hasAnyTx ? pt.txDbm : validFallbackTx,
        }));
      }
    }

    if (!isUp || timeline.length === 0) {
      return {
        timeline: [] as AlignedOpticalPoint[],
        rxPoints: [] as Array<{ idx: number; time: string; dbm: number }>,
        txPoints: [] as Array<{ idx: number; time: string; dbm: number }>,
        minDbm: null as number | null,
        maxDbm: null as number | null,
        latestDbm: null as number | null,
        deltaDbm: null as number | null,
        minTxDbm: null as number | null,
        maxTxDbm: null as number | null,
        latestTxDbm: null as number | null,
        deltaTxDbm: null as number | null,
        degradationState: 'offline' as DegradationState,
        txHealthState: 'offline' as TxHealthState,
        strokeColor: '#64748B',
        txStrokeColor: '#64748B',
        badgeText: 'No Signal',
        badgeClass: 'text-slate-400',
        txBadgeText: null as string | null,
        txBadgeClass: 'text-slate-400',
      };
    }

    const rxPoints = timeline
      .map((pt, idx) => (pt.rxDbm !== null ? { idx, time: pt.time, dbm: pt.rxDbm } : null))
      .filter((pt): pt is { idx: number; time: string; dbm: number } => pt !== null);

    const txPoints = timeline
      .map((pt, idx) => (pt.txDbm !== null ? { idx, time: pt.time, dbm: pt.txDbm } : null))
      .filter((pt): pt is { idx: number; time: string; dbm: number } => pt !== null);

    // RX degradation assessment
    let minDbm: number | null = null;
    let maxDbm: number | null = null;
    let latestDbm: number | null = null;
    let deltaDbm: number | null = null;
    let degradationState: DegradationState = 'offline';
    let strokeColor = '#64748B';
    let badgeText = 'No Rx';
    let badgeClass = 'text-slate-400';

    if (rxPoints.length > 0) {
      const vals = rxPoints.map((p) => p.dbm);
      minDbm = Math.min(...vals);
      maxDbm = Math.max(...vals);
      const firstDbm = vals[0];
      latestDbm = vals[vals.length - 1];
      deltaDbm = Number((latestDbm - firstDbm).toFixed(2));

      let halfDrift = deltaDbm;
      if (vals.length >= 4) {
        const mid = Math.floor(vals.length / 2);
        const firstAvg = vals.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
        const secondAvg = vals.slice(mid).reduce((a, b) => a + b, 0) / (vals.length - mid);
        halfDrift = Number((secondAvg - firstAvg).toFixed(2));
      }

      const isCritical =
        latestDbm < minRxThresholdDbm - 3.5 ||
        (latestDbm < minRxThresholdDbm && deltaDbm <= -0.4) ||
        deltaDbm <= -1.4;
      const isDegrading =
        !isCritical &&
        (latestDbm < minRxThresholdDbm ||
          (deltaDbm <= -0.35 && halfDrift <= -0.2) ||
          (latestDbm - minRxThresholdDbm <= 1.5 && halfDrift <= -0.15));

      degradationState = isCritical ? 'critical' : isDegrading ? 'degrading' : 'stable';
      strokeColor =
        degradationState === 'critical'
          ? '#F43F5E'
          : degradationState === 'degrading'
          ? '#F59E0B'
          : '#10B981';

      badgeText =
        degradationState === 'critical'
          ? latestDbm < minRxThresholdDbm
            ? 'LOS Risk'
            : `Drop ${deltaDbm.toFixed(2)}dB`
          : degradationState === 'degrading'
          ? `Degrading ${deltaDbm < 0 ? deltaDbm.toFixed(2) : ''}`.trim()
          : 'Rx Stable';

      badgeClass =
        degradationState === 'critical'
          ? 'text-rose-300 font-semibold'
          : degradationState === 'degrading'
          ? 'text-amber-300 font-semibold'
          : 'text-emerald-300';
    }

    // TX transmit-path health assessment
    let minTxDbm: number | null = null;
    let maxTxDbm: number | null = null;
    let latestTxDbm: number | null = null;
    let deltaTxDbm: number | null = null;
    let txHealthState: TxHealthState = 'offline';
    let txStrokeColor = '#38BDF8';
    let txBadgeText: string | null = null;
    let txBadgeClass = 'text-sky-300';

    if (txPoints.length > 0) {
      const txVals = txPoints.map((p) => p.dbm);
      minTxDbm = Math.min(...txVals);
      maxTxDbm = Math.max(...txVals);
      const firstTx = txVals[0];
      latestTxDbm = txVals[txVals.length - 1];
      deltaTxDbm = Number((latestTxDbm - firstTx).toFixed(2));

      const effectiveMinTx = minTxThresholdDbm ?? -9.5;
      const txCritical = latestTxDbm < effectiveMinTx - 2.0 || deltaTxDbm <= -1.2;
      const txWarning = !txCritical && (latestTxDbm < effectiveMinTx || deltaTxDbm <= -0.45);

      txHealthState = txCritical ? 'critical' : txWarning ? 'warning' : 'healthy';
      txStrokeColor = txCritical ? '#FB7185' : txWarning ? '#FBBF24' : '#38BDF8';
      txBadgeText = txCritical
        ? 'TX Low'
        : txWarning
        ? `TX Drift ${deltaTxDbm < 0 ? deltaTxDbm.toFixed(2) : ''}`.trim()
        : 'TX Ok';
      txBadgeClass = txCritical
        ? 'text-rose-300 font-semibold'
        : txWarning
        ? 'text-amber-300 font-semibold'
        : 'text-sky-300';
    }

    return {
      timeline,
      rxPoints,
      txPoints,
      minDbm,
      maxDbm,
      latestDbm,
      deltaDbm,
      minTxDbm,
      maxTxDbm,
      latestTxDbm,
      deltaTxDbm,
      degradationState,
      txHealthState,
      strokeColor,
      txStrokeColor,
      badgeText,
      badgeClass,
      txBadgeText,
      txBadgeClass,
    };
  }, [series, isUp, fallbackRxDbm, fallbackTxDbm, minRxThresholdDbm, minTxThresholdDbm]);

  const width = 240;
  const height = compact ? 40 : 48;
  const padX = 7;
  const padY = 6;

  const chartGeom = useMemo(() => {
    const totalLen = analysis.timeline.length;
    if (totalLen === 0) return null;

    const xScale = scaleLinear()
      .domain([0, Math.max(1, totalLen - 1)])
      .range([padX, width - padX]);

    // RX Y-Scale (lower ~70% band when both RX and TX exist, or full height when RX-only)
    const hasRx = analysis.rxPoints.length > 0;
    const hasTx = analysis.txPoints.length > 0;

    let rxLinePath = '';
    let rxAreaPath = '';
    let thresholdY: number | null = null;
    let minX = padX;
    let minY = height - padY;
    let latestRxX = padX;
    let latestRxY = height - padY;
    let yScaleRx: ((v: number) => number) | null = null;

    if (hasRx) {
      const minVal = analysis.minDbm ?? analysis.rxPoints[0].dbm;
      const maxVal = analysis.maxDbm ?? analysis.rxPoints[0].dbm;
      const includeThreshold = minVal <= minRxThresholdDbm + 1.5;

      const rawLow = includeThreshold ? Math.min(minVal, minRxThresholdDbm) : minVal;
      const rawHigh = includeThreshold ? Math.max(maxVal, minRxThresholdDbm) : maxVal;
      const span = Math.max(0.8, rawHigh - rawLow);
      const domainLow = rawLow - span * 0.16;
      const domainHigh = rawHigh + span * 0.16;

      const rxRangeTop = hasTx ? padY + Math.round((height - padY * 2) * 0.24) : padY;
      const rxScale = scaleLinear()
        .domain([domainLow, domainHigh])
        .range([height - padY, rxRangeTop]);
      yScaleRx = rxScale;

      const rxLineGen = d3Line<{ idx: number; time: string; dbm: number }>()
        .x((d) => xScale(d.idx))
        .y((d) => rxScale(d.dbm))
        .curve(curveMonotoneX);

      const rxAreaGen = d3Area<{ idx: number; time: string; dbm: number }>()
        .x((d) => xScale(d.idx))
        .y0(height - padY)
        .y1((d) => rxScale(d.dbm))
        .curve(curveMonotoneX);

      rxLinePath = rxLineGen(analysis.rxPoints) || '';
      rxAreaPath = rxAreaGen(analysis.rxPoints) || '';
      thresholdY =
        includeThreshold && minRxThresholdDbm >= domainLow && minRxThresholdDbm <= domainHigh
          ? rxScale(minRxThresholdDbm)
          : null;

      let minPointIdx = 0;
      for (let i = 1; i < analysis.rxPoints.length; i++) {
        if (analysis.rxPoints[i].dbm < analysis.rxPoints[minPointIdx].dbm) minPointIdx = i;
      }
      const latestRxPt = analysis.rxPoints[analysis.rxPoints.length - 1];
      minX = xScale(analysis.rxPoints[minPointIdx].idx);
      minY = rxScale(analysis.rxPoints[minPointIdx].dbm);
      latestRxX = xScale(latestRxPt.idx);
      latestRxY = rxScale(latestRxPt.dbm);
    }

    // TX Y-Scale (upper band when paired with RX, or full height when TX-only, so fluctuations remain distinct)
    let txLinePath = '';
    let latestTxX = padX;
    let latestTxY = padY;
    let yScaleTx: ((v: number) => number) | null = null;

    if (hasTx) {
      const txMinVal = analysis.minTxDbm ?? analysis.txPoints[0].dbm;
      const txMaxVal = analysis.maxTxDbm ?? analysis.txPoints[0].dbm;
      const txSpan = Math.max(0.45, txMaxVal - txMinVal);
      const txDomainLow = txMinVal - txSpan * 0.22;
      const txDomainHigh = txMaxVal + txSpan * 0.22;

      const txRangeBottom = hasRx ? padY + Math.round((height - padY * 2) * 0.52) : height - padY;
      const txScale = scaleLinear()
        .domain([txDomainLow, txDomainHigh])
        .range([txRangeBottom, padY]);
      yScaleTx = txScale;

      const txLineGen = d3Line<{ idx: number; time: string; dbm: number }>()
        .x((d) => xScale(d.idx))
        .y((d) => txScale(d.dbm))
        .curve(curveMonotoneX);

      txLinePath = txLineGen(analysis.txPoints) || '';
      const latestTxPt = analysis.txPoints[analysis.txPoints.length - 1];
      latestTxX = xScale(latestTxPt.idx);
      latestTxY = txScale(latestTxPt.dbm);
    }

    return {
      hasRx,
      hasTx,
      rxLinePath,
      rxAreaPath,
      txLinePath,
      thresholdY,
      xScale,
      yScaleRx,
      yScaleTx,
      minX,
      minY,
      latestRxX,
      latestRxY,
      latestTxX,
      latestTxY,
    };
  }, [
    analysis.timeline.length,
    analysis.rxPoints,
    analysis.txPoints,
    analysis.minDbm,
    analysis.maxDbm,
    analysis.minTxDbm,
    analysis.maxTxDbm,
    minRxThresholdDbm,
    width,
    height,
  ]);

  const activeHoverPoint =
    hoverIdx !== null && analysis.timeline[hoverIdx] ? analysis.timeline[hoverIdx] : null;
  const activeHoverX =
    hoverIdx !== null && chartGeom ? chartGeom.xScale(hoverIdx) : null;
  const activeHoverRxY =
    hoverIdx !== null &&
    activeHoverPoint &&
    activeHoverPoint.rxDbm !== null &&
    chartGeom?.yScaleRx
      ? chartGeom.yScaleRx(activeHoverPoint.rxDbm)
      : null;
  const activeHoverTxY =
    hoverIdx !== null &&
    activeHoverPoint &&
    activeHoverPoint.txDbm !== null &&
    chartGeom?.yScaleTx
      ? chartGeom.yScaleTx(activeHoverPoint.txDbm)
      : null;

  const updateHoverFromClientX = (clientX: number, rect: DOMRect) => {
    if (analysis.timeline.length === 0 || rect.width <= 0) return;
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (analysis.timeline.length - 1));
    setHoverIdx(idx);
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updateHoverFromClientX(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    updateHoverFromClientX(touch.clientX, e.currentTarget.getBoundingClientRect());
  };

  const tooltipAlignStyle = useMemo<React.CSSProperties | null>(() => {
    if (activeHoverX === null) return null;
    const pct = Math.max(0, Math.min(100, (activeHoverX / width) * 100));
    if (pct < 24) {
      return { left: '0%', transform: 'translateX(0)' };
    }
    if (pct > 76) {
      return { left: '100%', transform: 'translateX(-100%)' };
    }
    return { left: `${pct.toFixed(1)}%`, transform: 'translateX(-50%)' };
  }, [activeHoverX, width]);

  return (
    <div className="pt-2 border-t border-[#1D1646] space-y-1 w-full">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums text-[#8B83B8]">
        <span className="truncate flex items-center gap-1.5">
          <span>{label}</span>
          {analysis.degradationState !== 'offline' && (
            <>
              <span>·</span>
              <span className={analysis.badgeClass}>{analysis.badgeText}</span>
            </>
          )}
          {analysis.txBadgeText && (
            <>
              <span>·</span>
              <span className={analysis.txBadgeClass}>{analysis.txBadgeText}</span>
            </>
          )}
        </span>

        {activeHoverPoint ? (
          <span className="text-cyan-200 shrink-0 font-semibold">
            {activeHoverPoint.time}
            {activeHoverPoint.rxDbm !== null
              ? ` · RX ${activeHoverPoint.rxDbm.toFixed(2)}`
              : ''}
            {activeHoverPoint.txDbm !== null
              ? ` · TX ${activeHoverPoint.txDbm > 0 ? '+' : ''}${activeHoverPoint.txDbm.toFixed(2)}`
              : ''}{' '}
            dBm
          </span>
        ) : analysis.latestDbm !== null || analysis.latestTxDbm !== null ? (
          <span className="flex items-center gap-2 shrink-0 text-[#C4BEE8]">
            {analysis.minDbm !== null && analysis.maxDbm !== null && (
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block w-2 h-0.5 rounded"
                  style={{ backgroundColor: analysis.strokeColor }}
                />
                <span>
                  RX{' '}
                  {compact
                    ? `${analysis.latestDbm!.toFixed(1)}`
                    : `${analysis.minDbm.toFixed(1)}..${analysis.maxDbm.toFixed(1)}`}
                </span>
              </span>
            )}
            {analysis.latestTxDbm !== null && (
              <span className="inline-flex items-center gap-1 text-sky-200">
                <span
                  className="inline-block w-2 h-0.5 rounded"
                  style={{ backgroundColor: analysis.txStrokeColor }}
                />
                <span>
                  TX{' '}
                  {compact
                    ? `${analysis.latestTxDbm > 0 ? '+' : ''}${analysis.latestTxDbm.toFixed(1)}`
                    : `${analysis.minTxDbm! > 0 ? '+' : ''}${analysis.minTxDbm!.toFixed(1)}..${
                        analysis.maxTxDbm! > 0 ? '+' : ''
                      }${analysis.maxTxDbm!.toFixed(1)}`}
                </span>
              </span>
            )}
          </span>
        ) : (
          <span className="text-slate-500 shrink-0">No Signal</span>
        )}
      </div>

      <div className={`relative w-full ${compact ? 'h-[40px]' : 'h-[48px]'}`}>
        {activeHoverPoint && tooltipAlignStyle && (
          <div
            role="status"
            style={tooltipAlignStyle}
            className="pointer-events-none absolute bottom-full mb-1.5 z-30 rounded-lg bg-[#0D0926]/95 border border-cyan-400/55 px-2.5 py-1.5 shadow-xl backdrop-blur-sm whitespace-nowrap font-mono tabular-nums text-[10px] leading-tight"
          >
            <div className="text-[#C4BEE8] font-semibold border-b border-[#251E58] pb-0.5 mb-0.5">
              {activeHoverPoint.time}
            </div>
            <div className="flex items-center gap-2.5">
              {activeHoverPoint.rxDbm !== null && (
                <span className="inline-flex items-center gap-1 text-white">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: analysis.strokeColor }}
                  />
                  <span className="text-[#9E97C8]">RX</span>
                  <span className="font-bold">{activeHoverPoint.rxDbm.toFixed(2)} dBm</span>
                </span>
              )}
              {activeHoverPoint.txDbm !== null && (
                <span className="inline-flex items-center gap-1 text-sky-200">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: analysis.txStrokeColor }}
                  />
                  <span className="text-[#9E97C8]">TX</span>
                  <span className="font-bold">
                    {activeHoverPoint.txDbm > 0 ? '+' : ''}
                    {activeHoverPoint.txDbm.toFixed(2)} dBm
                  </span>
                </span>
              )}
            </div>
          </div>
        )}

        {chartGeom ? (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-full block overflow-visible cursor-crosshair select-none touch-none"
            role="img"
            aria-label={`${portId} 30 minute RX and TX optical power trend (${analysis.badgeText}${
              analysis.txBadgeText ? `, ${analysis.txBadgeText}` : ''
            })`}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            onTouchStart={handleTouchMove}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={safeId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={analysis.strokeColor} stopOpacity={0.32} />
                <stop offset="95%" stopColor={analysis.strokeColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>

            {chartGeom.thresholdY !== null && (
              <line
                x1={padX}
                y1={chartGeom.thresholdY}
                x2={width - padX}
                y2={chartGeom.thresholdY}
                stroke="#F59E0B"
                strokeWidth={1}
                strokeDasharray="3 3"
                strokeOpacity={0.55}
              />
            )}

            {/* RX Area + Line */}
            {chartGeom.hasRx && (
              <>
                <path d={chartGeom.rxAreaPath} fill={`url(#${safeId})`} />
                <path
                  d={chartGeom.rxLinePath}
                  fill="none"
                  stroke={analysis.strokeColor}
                  strokeWidth={activeHoverPoint ? 2.0 : 1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}

            {/* TX Historical Trend Line */}
            {chartGeom.hasTx && (
              <path
                d={chartGeom.txLinePath}
                fill="none"
                stroke={analysis.txStrokeColor}
                strokeWidth={activeHoverPoint ? 1.8 : 1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Highlight RX minimum dip point if below latest */}
            {chartGeom.hasRx &&
              analysis.minDbm !== null &&
              analysis.latestDbm !== null &&
              analysis.minDbm < analysis.latestDbm - 0.15 && (
                <circle
                  cx={chartGeom.minX}
                  cy={chartGeom.minY}
                  r={2.1}
                  fill="#F59E0B"
                  stroke="#09061A"
                  strokeWidth={0.8}
                />
              )}

            {/* Live pulsing halo + rightmost dots for active RX and TX telemetry */}
            {isLive && chartGeom.hasRx && (
              <circle
                cx={chartGeom.latestRxX}
                cy={chartGeom.latestRxY}
                r={3}
                fill={analysis.strokeColor}
                fillOpacity={0.22}
                stroke={analysis.strokeColor}
                strokeWidth={1.1}
              >
                <animate
                  attributeName="r"
                  values="3;8.5"
                  dur="2.1s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.75;0"
                  dur="2.1s"
                  repeatCount="indefinite"
                />
              </circle>
            )}
            {chartGeom.hasRx && (
              <circle
                cx={chartGeom.latestRxX}
                cy={chartGeom.latestRxY}
                r={2.6}
                fill={analysis.strokeColor}
                stroke="#09061A"
                strokeWidth={1}
              />
            )}

            {isLive && chartGeom.hasTx && (
              <circle
                cx={chartGeom.latestTxX}
                cy={chartGeom.latestTxY}
                r={2.5}
                fill={analysis.txStrokeColor}
                fillOpacity={0.2}
                stroke={analysis.txStrokeColor}
                strokeWidth={1}
              >
                <animate
                  attributeName="r"
                  values="2.5;7"
                  dur="2.1s"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0.7;0"
                  dur="2.1s"
                  repeatCount="indefinite"
                />
              </circle>
            )}
            {chartGeom.hasTx && (
              <circle
                cx={chartGeom.latestTxX}
                cy={chartGeom.latestTxY}
                r={2.4}
                fill={analysis.txStrokeColor}
                stroke="#09061A"
                strokeWidth={1}
              />
            )}

            {/* Hover scrub guide + luminous dual dots */}
            {activeHoverX !== null && (activeHoverRxY !== null || activeHoverTxY !== null) && (
              <>
                <line
                  x1={activeHoverX}
                  y1={2}
                  x2={activeHoverX}
                  y2={height - 2}
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  strokeDasharray="2 2"
                  strokeOpacity={0.85}
                />
                {activeHoverRxY !== null && (
                  <>
                    <circle
                      cx={activeHoverX}
                      cy={activeHoverRxY}
                      r={6.2}
                      fill={analysis.strokeColor}
                      fillOpacity={0.22}
                    />
                    <circle
                      cx={activeHoverX}
                      cy={activeHoverRxY}
                      r={3.4}
                      fill={analysis.strokeColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.1}
                    />
                  </>
                )}
                {activeHoverTxY !== null && (
                  <>
                    <circle
                      cx={activeHoverX}
                      cy={activeHoverTxY}
                      r={5.8}
                      fill={analysis.txStrokeColor}
                      fillOpacity={0.22}
                    />
                    <circle
                      cx={activeHoverX}
                      cy={activeHoverTxY}
                      r={3.2}
                      fill={analysis.txStrokeColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.1}
                    />
                  </>
                )}
              </>
            )}
          </svg>
        ) : (
          <div className="h-full flex items-center justify-center text-[10px] font-mono text-slate-500 border-b border-dashed border-[#241C55]">
            Link Down / Optical Trend Unavailable (30m)
          </div>
        )}
      </div>
    </div>
  );
};
