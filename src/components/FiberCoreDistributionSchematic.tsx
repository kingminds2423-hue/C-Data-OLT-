import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  Eye,
  GitBranch,
  Layers,
  Maximize2,
  RotateCcw,
  Search,
  Server,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CustomerProfile,
  FiberCableCoreCount,
  FiberSplitterUnit,
  OltPort,
  OnuDevice,
} from '../types/olt';
import {
  CustomerOpticalCableTrace,
  FIBER_CABLE_CORE_OPTIONS,
  FiberColorSpec,
  TIA_FIBER_COLORS,
  buildCustomerOpticalCableTrace,
  getConfiguredPonCableCoreCount,
  getFiberColor,
  getFiberTubeNumber,
} from '../utils/fiberCoreMap';

interface FiberCoreDistributionSchematicProps {
  ponPorts: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  fiberSplitters?: FiberSplitterUnit[];
  onChangePonCableCores?: (ponPortId: string, cores: FiberCableCoreCount) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  onOpenCableRoutes?: () => void;
}

type AuditFilterMode = 'all' | 'active' | 'spare' | 'faults' | 'shared';

type CoreAuditState = 'healthy' | 'warning' | 'critical' | 'spare';

interface CoreNodeData {
  id: string;
  kind: 'core';
  ponPortId: string;
  coreNumber: number;
  tubeNumber: number;
  tubeColor: FiberColorSpec;
  color: FiberColorSpec;
  cableCoreCount: FiberCableCoreCount;
  traces: CustomerOpticalCableTrace[];
  state: CoreAuditState;
  isShared: boolean;
  hasCollision: boolean;
  splitterNames: string[];
  x: number;
  y: number;
}

interface PonNodeData {
  id: string;
  kind: 'pon';
  port: OltPort;
  cableCoreCount: FiberCableCoreCount;
  usedCoreCount: number;
  faultCoreCount: number;
  onuCount: number;
  x: number;
  y: number;
}

interface TjNodeData {
  id: string;
  kind: 'tj';
  ponPortId: string;
  coreNumber: number;
  tjBoxName: string;
  splitterLabel: string | null;
  distanceMeters: number;
  spliceLossDb: number;
  hasFault: boolean;
  traces: CustomerOpticalCableTrace[];
  x: number;
  y: number;
}

interface OnuNodeData {
  id: string;
  kind: 'onu';
  ponPortId: string;
  coreNumber: number;
  tjNodeId: string;
  onu: OnuDevice;
  trace: CustomerOpticalCableTrace;
  state: Exclude<CoreAuditState, 'spare'>;
  x: number;
  y: number;
}

type SchematicNode = PonNodeData | CoreNodeData | TjNodeData | OnuNodeData;

interface SchematicLink {
  id: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  stroke: string;
  strokeWidth: number;
  dashed: boolean;
  isFault: boolean;
  isSpare: boolean;
  ponPortId: string;
  coreKey: string;
  tjKey?: string;
  onuId?: string;
}

type SelectedSchematicTarget =
  | { kind: 'pon'; ponPortId: string }
  | { kind: 'core'; ponPortId: string; coreNumber: number }
  | { kind: 'tj'; tjNodeId: string }
  | { kind: 'onu'; onuId: string };

const NODE_DIMENSIONS = {
  ponW: 196,
  ponH: 74,
  coreW: 224,
  coreH: 46,
  tjW: 214,
  tjH: 52,
  onuW: 238,
  onuH: 46,
} as const;

const COL_X = {
  pon: 40,
  core: 316,
  tj: 624,
  onu: 924,
} as const;

function resolveTraceSeverity(trace: CustomerOpticalCableTrace): Exclude<CoreAuditState, 'spare'> {
  if (trace.faultSeverity === 'Critical') return 'critical';
  if (trace.faultSeverity === 'Warning') return 'warning';
  return 'healthy';
}

function getStateStrokeColor(state: CoreAuditState, fallbackHex: string): string {
  if (state === 'critical') return '#F43F5E';
  if (state === 'warning') return '#F59E0B';
  if (state === 'spare') return '#475569';
  return fallbackHex;
}

export const FiberCoreDistributionSchematic: React.FC<FiberCoreDistributionSchematicProps> = ({
  ponPorts,
  onus,
  customers = [],
  fiberSplitters = [],
  onChangePonCableCores,
  onInspectLine,
  onOpenAuditForOnu,
  onOpenCableRoutes,
}) => {
  const [selectedPonIds, setSelectedPonIds] = useState<string[]>(() =>
    ponPorts.map((p) => p.id)
  );
  const [auditFilter, setAuditFilter] = useState<AuditFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<SelectedSchematicTarget | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const currentTransformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);

  // Keep selectedPonIds synchronized when PON ports list updates
  useEffect(() => {
    setSelectedPonIds((prev) => {
      const validIds = new Set(ponPorts.map((p) => p.id));
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      return ponPorts.map((p) => p.id);
    });
  }, [ponPorts]);

  const customerByOnuOrCode = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
      if (c.routerMac) map.set(c.routerMac.toUpperCase(), c);
    }
    return map;
  }, [customers]);

  const splitterById = useMemo(() => {
    const map = new Map<string, FiberSplitterUnit>();
    for (const s of fiberSplitters) {
      map.set(s.id, s);
    }
    return map;
  }, [fiberSplitters]);

  const activePonPorts = useMemo(
    () => ponPorts.filter((p) => selectedPonIds.includes(p.id)),
    [ponPorts, selectedPonIds]
  );

  // Build traces for all ONUs on selected PON ports
  const allTracesByPon = useMemo(() => {
    const map = new Map<string, CustomerOpticalCableTrace[]>();
    for (const pon of ponPorts) {
      map.set(pon.id, []);
    }
    for (const onu of onus) {
      const pon = ponPorts.find((p) => p.id === onu.ponPortId) || null;
      const customer =
        customerByOnuOrCode.get(onu.id) ||
        customerByOnuOrCode.get(onu.mac.toUpperCase()) ||
        null;
      const trace = buildCustomerOpticalCableTrace(onu, pon, customer);
      const bucket = map.get(onu.ponPortId) || [];
      bucket.push(trace);
      map.set(onu.ponPortId, bucket);
    }
    return map;
  }, [ponPorts, onus, customerByOnuOrCode]);

  const onuById = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) map.set(o.id, o);
    return map;
  }, [onus]);

  // Build normalized graph layout coordinates for D3 schematic
  const schematicGraph = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const ponNodes: PonNodeData[] = [];
    const coreNodes: CoreNodeData[] = [];
    const tjNodes: TjNodeData[] = [];
    const onuNodes: OnuNodeData[] = [];
    const links: SchematicLink[] = [];

    const coreLookup = new Map<string, CoreNodeData>();
    const tjLookup = new Map<string, TjNodeData>();
    const onuLookup = new Map<string, OnuNodeData>();
    const ponLookup = new Map<string, PonNodeData>();

    let totalPhysicalCores = 0;
    let totalUtilizedCores = 0;
    let totalSpareCores = 0;
    let totalFaultCores = 0;
    let totalSharedCores = 0;
    let totalCollisionCores = 0;
    let totalMappedOnus = 0;

    let cursorY = 36;
    const PON_LANE_GAP = 42;
    const CORE_ROW_GAP = 16;
    const ONU_ROW_GAP = 14;

    for (const pon of activePonPorts) {
      const cableCoreCount = getConfiguredPonCableCoreCount(pon, pon.id);
      const ponTraces = allTracesByPon.get(pon.id) || [];

      // Group traces by physical OLT core number (clamped/expanded up to max core seen if custom)
      const maxTraceCore = ponTraces.reduce<number>(
        (acc, t) => Math.max(acc, t.oltCoreNumber),
        cableCoreCount
      );
      const coreSlotCount = Math.max(cableCoreCount, maxTraceCore);

      const tracesByCore = new Map<number, CustomerOpticalCableTrace[]>();
      for (let c = 1; c <= coreSlotCount; c++) {
        tracesByCore.set(c, []);
      }
      for (const t of ponTraces) {
        const list = tracesByCore.get(t.oltCoreNumber) || [];
        list.push(t);
        tracesByCore.set(t.oltCoreNumber, list);
      }

      const visibleCores: Array<{
        coreNumber: number;
        traces: CustomerOpticalCableTrace[];
        state: CoreAuditState;
        isShared: boolean;
        hasCollision: boolean;
        splitterNames: string[];
      }> = [];

      let ponUsedCores = 0;
      let ponFaultCores = 0;

      for (let coreNum = 1; coreNum <= coreSlotCount; coreNum++) {
        const coreTraces = tracesByCore.get(coreNum) || [];
        const hasCritical = coreTraces.some((t) => resolveTraceSeverity(t) === 'critical');
        const hasWarning = coreTraces.some((t) => resolveTraceSeverity(t) === 'warning');
        const state: CoreAuditState =
          coreTraces.length === 0
            ? 'spare'
            : hasCritical
            ? 'critical'
            : hasWarning
            ? 'warning'
            : 'healthy';

        const splitterSet = new Set<string>();
        let unsplitDirectCount = 0;
        for (const t of coreTraces) {
          const explicitSplitter = t.routeConfig.splitterId
            ? splitterById.get(t.routeConfig.splitterId)?.name
            : t.routeConfig.splitterName;
          const hopSplitter = t.hops.find((h) => h.splitterApplied)?.splitterApplied;
          const spLabel = explicitSplitter || hopSplitter;
          if (spLabel) {
            splitterSet.add(spLabel);
          } else {
            unsplitDirectCount += 1;
          }
        }

        const isShared = coreTraces.length > 1;
        const hasCollision = unsplitDirectCount > 1;

        totalPhysicalCores += 1;
        if (coreTraces.length > 0) {
          totalUtilizedCores += 1;
          ponUsedCores += 1;
        } else {
          totalSpareCores += 1;
        }
        if (state === 'critical' || state === 'warning') {
          totalFaultCores += 1;
          ponFaultCores += 1;
        }
        if (isShared) totalSharedCores += 1;
        if (hasCollision) totalCollisionCores += 1;

        // Apply audit filter
        if (auditFilter === 'active' && coreTraces.length === 0) continue;
        if (auditFilter === 'spare' && coreTraces.length > 0) continue;
        if (auditFilter === 'faults' && state !== 'critical' && state !== 'warning') continue;
        if (auditFilter === 'shared' && !isShared) continue;

        // Apply search query filter
        if (query) {
          const coreColor = getFiberColor(coreNum);
          const coreText = `core #${coreNum} ${coreColor.nameEn} ${coreColor.nameBn} ${pon.id} ${pon.label}`.toLowerCase();
          const traceMatches = coreTraces.some((t) =>
            [
              t.customerName,
              t.customerCode,
              t.onuName,
              t.feederTjName,
              t.areaZone,
              t.oltCoreColor.nameEn,
              t.oltCoreColor.nameBn,
              onuById.get(t.onuId)?.mac || '',
            ]
              .join(' ')
              .toLowerCase()
              .includes(query)
          );
          if (!coreText.includes(query) && !traceMatches) continue;
        }

        visibleCores.push({
          coreNumber: coreNum,
          traces: coreTraces,
          state,
          isShared,
          hasCollision,
          splitterNames: Array.from(splitterSet),
        });
      }

      if (visibleCores.length === 0) continue;

      const laneStartY = cursorY;
      const ponCoreNodes: CoreNodeData[] = [];

      for (const vc of visibleCores) {
        const coreStartY = cursorY;

        // Group traces on this core by first-stage / primary TJ box
        const tjGroupsMap = new Map<
          string,
          {
            tjBoxName: string;
            splitterLabel: string | null;
            distanceMeters: number;
            spliceLossDb: number;
            traces: CustomerOpticalCableTrace[];
          }
        >();

        for (const t of vc.traces) {
          const firstHop = t.hops[0];
          const tjName = firstHop?.tjBoxName || t.feederTjName || `${pon.id} Feeder TJ`;
          const explicitSplitter = t.routeConfig.splitterId
            ? splitterById.get(t.routeConfig.splitterId)?.name
            : t.routeConfig.splitterName;
          const hopSplitter = t.hops.find((h) => h.splitterApplied)?.splitterApplied;
          const spLabel = explicitSplitter || hopSplitter || null;

          const existing = tjGroupsMap.get(tjName);
          if (existing) {
            existing.traces.push(t);
            existing.spliceLossDb = Math.max(existing.spliceLossDb, firstHop?.spliceLossDb ?? 0);
            existing.distanceMeters = Math.max(
              existing.distanceMeters,
              firstHop?.distanceMeters ?? t.opticalAnalysis.cableLengthMeters
            );
            if (!existing.splitterLabel && spLabel) existing.splitterLabel = spLabel;
          } else {
            tjGroupsMap.set(tjName, {
              tjBoxName: tjName,
              splitterLabel: spLabel,
              distanceMeters: firstHop?.distanceMeters ?? t.opticalAnalysis.cableLengthMeters,
              spliceLossDb: firstHop?.spliceLossDb ?? 0.15,
              traces: [t],
            });
          }
        }

        const tjGroups = Array.from(tjGroupsMap.values());
        let coreHeightUsed = 0;

        if (tjGroups.length === 0) {
          // Spare core: single row height
          coreHeightUsed = NODE_DIMENSIONS.coreH;
        } else {
          let tjCursorY = coreStartY;
          for (const tjGrp of tjGroups) {
            const tjStartY = tjCursorY;
            const onuCountInTj = tjGrp.traces.length;
            const tjGroupHeight = Math.max(
              NODE_DIMENSIONS.tjH,
              onuCountInTj * NODE_DIMENSIONS.onuH + Math.max(0, onuCountInTj - 1) * ONU_ROW_GAP
            );

            const tjNodeId = `tj::${pon.id}::${vc.coreNumber}::${tjGrp.tjBoxName}`;
            const tjHasFault = tjGrp.traces.some((t) => resolveTraceSeverity(t) !== 'healthy');
            const tjY = tjStartY + (tjGroupHeight - NODE_DIMENSIONS.tjH) / 2;

            const tjNode: TjNodeData = {
              id: tjNodeId,
              kind: 'tj',
              ponPortId: pon.id,
              coreNumber: vc.coreNumber,
              tjBoxName: tjGrp.tjBoxName,
              splitterLabel: tjGrp.splitterLabel,
              distanceMeters: tjGrp.distanceMeters,
              spliceLossDb: tjGrp.spliceLossDb,
              hasFault: tjHasFault,
              traces: tjGrp.traces,
              x: COL_X.tj,
              y: tjY,
            };
            tjNodes.push(tjNode);
            tjLookup.set(tjNodeId, tjNode);

            // Position ONUs under this TJ group
            const onuStackH =
              onuCountInTj * NODE_DIMENSIONS.onuH + Math.max(0, onuCountInTj - 1) * ONU_ROW_GAP;
            let onuY = tjStartY + (tjGroupHeight - onuStackH) / 2;

            for (const t of tjGrp.traces) {
              const onuObj = onuById.get(t.onuId);
              if (!onuObj) continue;
              totalMappedOnus += 1;
              const onuState = resolveTraceSeverity(t);
              const onuNode: OnuNodeData = {
                id: t.onuId,
                kind: 'onu',
                ponPortId: pon.id,
                coreNumber: vc.coreNumber,
                tjNodeId,
                onu: onuObj,
                trace: t,
                state: onuState,
                x: COL_X.onu,
                y: onuY,
              };
              onuNodes.push(onuNode);
              onuLookup.set(onuNode.id, onuNode);

              // Link TJ -> ONU
              links.push({
                id: `link::${tjNodeId}::${t.onuId}`,
                sourceX: tjNode.x + NODE_DIMENSIONS.tjW,
                sourceY: tjNode.y + NODE_DIMENSIONS.tjH / 2,
                targetX: onuNode.x,
                targetY: onuNode.y + NODE_DIMENSIONS.onuH / 2,
                stroke: getStateStrokeColor(onuState, t.dropCoreColor.hex),
                strokeWidth: onuState === 'healthy' ? 2.2 : 2.6,
                dashed: onuState !== 'healthy',
                isFault: onuState !== 'healthy',
                isSpare: false,
                ponPortId: pon.id,
                coreKey: `${pon.id}::${vc.coreNumber}`,
                tjKey: tjNodeId,
                onuId: t.onuId,
              });

              onuY += NODE_DIMENSIONS.onuH + ONU_ROW_GAP;
            }

            // Link Core -> TJ
            const coreCenterY = coreStartY + Math.max(NODE_DIMENSIONS.coreH, tjGroupHeight) / 2;
            const fiberColor = getFiberColor(vc.coreNumber);
            links.push({
              id: `link::core-${pon.id}-${vc.coreNumber}::${tjNodeId}`,
              sourceX: COL_X.core + NODE_DIMENSIONS.coreW,
              sourceY: coreCenterY, // adjusted below once coreY is finalized
              targetX: tjNode.x,
              targetY: tjNode.y + NODE_DIMENSIONS.tjH / 2,
              stroke: getStateStrokeColor(tjHasFault ? vc.state : 'healthy', fiberColor.hex),
              strokeWidth: tjHasFault ? 2.8 : 2.4,
              dashed: tjHasFault,
              isFault: tjHasFault,
              isSpare: false,
              ponPortId: pon.id,
              coreKey: `${pon.id}::${vc.coreNumber}`,
              tjKey: tjNodeId,
            });

            tjCursorY += tjGroupHeight + CORE_ROW_GAP;
          }

          coreHeightUsed = Math.max(
            NODE_DIMENSIONS.coreH,
            tjCursorY - CORE_ROW_GAP - coreStartY
          );
        }

        const coreY = coreStartY + (coreHeightUsed - NODE_DIMENSIONS.coreH) / 2;
        const tubeNumber = getFiberTubeNumber(vc.coreNumber);
        const coreColor = getFiberColor(vc.coreNumber);
        const coreNode: CoreNodeData = {
          id: `${pon.id}::${vc.coreNumber}`,
          kind: 'core',
          ponPortId: pon.id,
          coreNumber: vc.coreNumber,
          tubeNumber,
          tubeColor: getFiberColor(tubeNumber),
          color: coreColor,
          cableCoreCount,
          traces: vc.traces,
          state: vc.state,
          isShared: vc.isShared,
          hasCollision: vc.hasCollision,
          splitterNames: vc.splitterNames,
          x: COL_X.core,
          y: coreY,
        };
        coreNodes.push(coreNode);
        ponCoreNodes.push(coreNode);
        coreLookup.set(coreNode.id, coreNode);

        // Fix Core -> TJ sourceY to exact core center
        for (const l of links) {
          if (l.coreKey === coreNode.id && !l.onuId && l.tjKey) {
            l.sourceY = coreY + NODE_DIMENSIONS.coreH / 2;
          }
        }

        cursorY = coreStartY + coreHeightUsed + CORE_ROW_GAP;
      }

      const laneEndY = cursorY - CORE_ROW_GAP;
      const laneHeight = Math.max(NODE_DIMENSIONS.ponH, laneEndY - laneStartY);
      const ponY = laneStartY + (laneHeight - NODE_DIMENSIONS.ponH) / 2;

      const ponNode: PonNodeData = {
        id: pon.id,
        kind: 'pon',
        port: pon,
        cableCoreCount,
        usedCoreCount: ponUsedCores,
        faultCoreCount: ponFaultCores,
        onuCount: ponTraces.length,
        x: COL_X.pon,
        y: ponY,
      };
      ponNodes.push(ponNode);
      ponLookup.set(ponNode.id, ponNode);

      // Links PON -> each visible Core
      for (const cNode of ponCoreNodes) {
        const isFault = cNode.state === 'critical' || cNode.state === 'warning';
        const isSpare = cNode.state === 'spare';
        links.push({
          id: `link::${pon.id}::${cNode.id}`,
          sourceX: ponNode.x + NODE_DIMENSIONS.ponW,
          sourceY: ponNode.y + NODE_DIMENSIONS.ponH / 2,
          targetX: cNode.x,
          targetY: cNode.y + NODE_DIMENSIONS.coreH / 2,
          stroke: getStateStrokeColor(cNode.state, cNode.color.hex),
          strokeWidth: isSpare ? 1.5 : isFault ? 2.8 : 2.4,
          dashed: isSpare || isFault,
          isFault,
          isSpare,
          ponPortId: pon.id,
          coreKey: cNode.id,
        });
      }

      cursorY = laneEndY + PON_LANE_GAP;
    }

    const totalHeight = Math.max(460, cursorY + 20);
    const totalWidth = COL_X.onu + NODE_DIMENSIONS.onuW + 52;

    return {
      width: totalWidth,
      height: totalHeight,
      ponNodes,
      coreNodes,
      tjNodes,
      onuNodes,
      links,
      ponLookup,
      coreLookup,
      tjLookup,
      onuLookup,
      stats: {
        totalPhysicalCores,
        totalUtilizedCores,
        totalSpareCores,
        totalFaultCores,
        totalSharedCores,
        totalCollisionCores,
        totalMappedOnus,
      },
    };
  }, [activePonPorts, allTracesByPon, auditFilter, searchQuery, splitterById, onuById]);

  const handleTogglePon = (ponId: string) => {
    setSelectedPonIds((prev) => {
      if (prev.includes(ponId)) {
        if (prev.length === 1) return prev; // Keep at least 1 selected
        return prev.filter((id) => id !== ponId);
      }
      return [...prev, ponId];
    });
  };

  const handleSelectAllPons = () => {
    setSelectedPonIds(ponPorts.map((p) => p.id));
  };

  const handleSelectFaultPons = () => {
    const faultPons = ponPorts
      .filter((p) => {
        const traces = allTracesByPon.get(p.id) || [];
        return traces.some((t) => t.faultSeverity !== 'Healthy');
      })
      .map((p) => p.id);
    if (faultPons.length > 0) {
      setSelectedPonIds(faultPons);
      setAuditFilter('faults');
    }
  };

  const fitSchematicToViewport = useCallback(() => {
    const svgEl = svgRef.current;
    const containerEl = containerRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !containerEl || !zoomBehavior) return;

    const availW = Math.max(320, containerEl.clientWidth - 16);
    const availH = Math.max(360, Math.min(680, containerEl.clientHeight || 560));
    const scaleX = availW / schematicGraph.width;
    const scaleY = availH / schematicGraph.height;
    const targetScale = Math.max(0.38, Math.min(1.05, Math.min(scaleX, scaleY) * 0.96));
    const tx = Math.max(12, (availW - schematicGraph.width * targetScale) / 2);
    const ty = 12;

    const nextTransform = d3.zoomIdentity.translate(tx, ty).scale(targetScale);
    d3.select(svgEl).transition().duration(260).call(zoomBehavior.transform, nextTransform);
  }, [schematicGraph.width, schematicGraph.height]);

  const handleZoomBy = (factor: number) => {
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    if (!svgEl || !zoomBehavior) return;
    d3.select(svgEl).transition().duration(180).call(zoomBehavior.scaleBy, factor);
  };

  // D3.js rendering & interactive path highlighting effect
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    // Subtle blueprint grid pattern in defs
    const defs = svg.append('defs');
    const pattern = defs
      .append('pattern')
      .attr('id', 'fiber-schematic-grid')
      .attr('width', 28)
      .attr('height', 28)
      .attr('patternUnits', 'userSpaceOnUse');
    pattern
      .append('path')
      .attr('d', 'M 28 0 L 0 0 0 28')
      .attr('fill', 'none')
      .attr('stroke', '#1E174D')
      .attr('stroke-width', 0.75);

    svg
      .append('rect')
      .attr('width', '100%')
      .attr('height', '100%')
      .attr('fill', 'url(#fiber-schematic-grid)');

    const zoomLayer = svg.append('g').attr('class', 'schematic-zoom-layer');

    // Stage column headers inside the zoom layer
    const stageHeaders = [
      { label: '1. SELECTED PON PORTS', x: COL_X.pon, w: NODE_DIMENSIONS.ponW },
      { label: '2. PHYSICAL FIBER CORES (TIA-598-A)', x: COL_X.core, w: NODE_DIMENSIONS.coreW },
      { label: '3. TJ SPLICE / SPLITTER HUBS', x: COL_X.tj, w: NODE_DIMENSIONS.tjW },
      { label: '4. MAPPED ONUS & LINE AUDIT', x: COL_X.onu, w: NODE_DIMENSIONS.onuW },
    ];

    const headerGroup = zoomLayer.append('g').attr('class', 'stage-headers');
    headerGroup
      .selectAll('text')
      .data(stageHeaders)
      .enter()
      .append('text')
      .attr('x', (d) => d.x)
      .attr('y', 18)
      .attr('fill', '#9E97C8')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('letter-spacing', '0.08em')
      .text((d) => d.label);

    // Draw D3 horizontal cubic Bézier fiber links
    const linkGenerator = d3
      .linkHorizontal<SchematicLink, { x: number; y: number }>()
      .source((d) => ({ x: d.sourceX, y: d.sourceY }))
      .target((d) => ({ x: d.targetX, y: d.targetY }))
      .x((pt) => pt.x)
      .y((pt) => pt.y);

    const linksLayer = zoomLayer.append('g').attr('class', 'fiber-links-layer');
    const linkPaths = linksLayer
      .selectAll<SVGPathElement, SchematicLink>('path.fiber-link')
      .data(schematicGraph.links, (d) => d.id)
      .enter()
      .append('path')
      .attr('class', 'fiber-link')
      .attr('d', (d) => linkGenerator(d) || '')
      .attr('fill', 'none')
      .attr('stroke', (d) => d.stroke)
      .attr('stroke-width', (d) => d.strokeWidth)
      .attr('stroke-opacity', (d) => (d.isSpare ? 0.35 : 0.85))
      .attr('stroke-dasharray', (d) => (d.isFault ? '6 4' : d.isSpare ? '3 4' : null));

    // Helper for highlighting active/selected/hovered path
    const applyFocusFilter = (
      focus:
        | { type: 'pon'; ponPortId: string }
        | { type: 'core'; coreKey: string }
        | { type: 'tj'; tjKey: string }
        | { type: 'onu'; onuId: string; coreKey: string; tjKey: string }
        | null
    ) => {
      if (!focus) {
        linkPaths
          .attr('stroke-opacity', (d) => (d.isSpare ? 0.35 : 0.85))
          .attr('stroke-width', (d) => d.strokeWidth);
        zoomLayer.selectAll('.schematic-node').attr('opacity', 1);
        return;
      }

      linkPaths
        .attr('stroke-opacity', (d) => {
          if (focus.type === 'pon') return d.ponPortId === focus.ponPortId ? 0.98 : 0.12;
          if (focus.type === 'core') return d.coreKey === focus.coreKey ? 0.98 : 0.12;
          if (focus.type === 'tj') {
            return d.tjKey === focus.tjKey || (d.coreKey === focus.tjKey.split('::').slice(0, 2).join('::') && !d.tjKey)
              ? 0.98
              : 0.12;
          }
          if (focus.type === 'onu') {
            const matchesCorePon = d.coreKey === focus.coreKey && !d.tjKey;
            const matchesCoreTj = d.tjKey === focus.tjKey && !d.onuId;
            const matchesTjOnu = d.onuId === focus.onuId;
            return matchesCorePon || matchesCoreTj || matchesTjOnu ? 1 : 0.12;
          }
          return 0.85;
        })
        .attr('stroke-width', (d) => {
          if (focus.type === 'pon' && d.ponPortId === focus.ponPortId) return d.strokeWidth + 0.8;
          if (focus.type === 'core' && d.coreKey === focus.coreKey) return d.strokeWidth + 1;
          if (focus.type === 'onu' && d.onuId === focus.onuId) return d.strokeWidth + 1.2;
          return d.strokeWidth;
        });

      zoomLayer.selectAll<SVGGElement, SchematicNode>('.schematic-node').attr('opacity', (node) => {
        if (focus.type === 'pon') {
          if (node.kind === 'pon') return node.id === focus.ponPortId ? 1 : 0.28;
          return node.ponPortId === focus.ponPortId ? 1 : 0.25;
        }
        if (focus.type === 'core') {
          const [ponId] = focus.coreKey.split('::');
          if (node.kind === 'pon') return node.id === ponId ? 1 : 0.25;
          if (node.kind === 'core') return node.id === focus.coreKey ? 1 : 0.22;
          if (node.kind === 'tj') return `${node.ponPortId}::${node.coreNumber}` === focus.coreKey ? 1 : 0.22;
          if (node.kind === 'onu') return `${node.ponPortId}::${node.coreNumber}` === focus.coreKey ? 1 : 0.22;
        }
        if (focus.type === 'tj') {
          const parts = focus.tjKey.split('::');
          const cKey = `${parts[0]}::${parts[1]}`;
          if (node.kind === 'pon') return node.id === parts[0] ? 1 : 0.25;
          if (node.kind === 'core') return node.id === cKey ? 1 : 0.22;
          if (node.kind === 'tj') return node.id === focus.tjKey ? 1 : 0.22;
          if (node.kind === 'onu') return node.tjNodeId === focus.tjKey ? 1 : 0.22;
        }
        if (focus.type === 'onu') {
          const [ponId] = focus.coreKey.split('::');
          if (node.kind === 'pon') return node.id === ponId ? 1 : 0.25;
          if (node.kind === 'core') return node.id === focus.coreKey ? 1 : 0.22;
          if (node.kind === 'tj') return node.id === focus.tjKey ? 1 : 0.22;
          if (node.kind === 'onu') return node.id === focus.onuId ? 1 : 0.22;
        }
        return 1;
      });
    };

    const getSelectionFocus = (target: SelectedSchematicTarget | null) => {
      if (!target) return null;
      if (target.kind === 'pon') return { type: 'pon' as const, ponPortId: target.ponPortId };
      if (target.kind === 'core') {
        return { type: 'core' as const, coreKey: `${target.ponPortId}::${target.coreNumber}` };
      }
      if (target.kind === 'tj') return { type: 'tj' as const, tjKey: target.tjNodeId };
      const onuNode = schematicGraph.onuLookup.get(target.onuId);
      if (!onuNode) return null;
      return {
        type: 'onu' as const,
        onuId: target.onuId,
        coreKey: `${onuNode.ponPortId}::${onuNode.coreNumber}`,
        tjKey: onuNode.tjNodeId,
      };
    };

    // Nodes layer
    const nodesLayer = zoomLayer.append('g').attr('class', 'schematic-nodes-layer');

    // 1. PON Port Nodes
    const ponGroups = nodesLayer
      .selectAll<SVGGElement, PonNodeData>('g.pon-node')
      .data(schematicGraph.ponNodes, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', 'schematic-node pon-node')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .on('mouseenter', (_, d) => applyFocusFilter({ type: 'pon', ponPortId: d.id }))
      .on('mouseleave', () => applyFocusFilter(getSelectionFocus(selectedTarget)))
      .on('click', (event, d) => {
        event.stopPropagation();
        setSelectedTarget({ kind: 'pon', ponPortId: d.id });
      });

    ponGroups
      .append('rect')
      .attr('width', NODE_DIMENSIONS.ponW)
      .attr('height', NODE_DIMENSIONS.ponH)
      .attr('rx', 10)
      .attr('fill', '#16103D')
      .attr('stroke', (d) =>
        selectedTarget?.kind === 'pon' && selectedTarget.ponPortId === d.id
          ? '#22D3EE'
          : d.faultCoreCount > 0
          ? '#F59E0B'
          : '#382E7A'
      )
      .attr('stroke-width', (d) =>
        selectedTarget?.kind === 'pon' && selectedTarget.ponPortId === d.id ? 2.2 : 1.4
      );

    ponGroups
      .append('text')
      .attr('x', 12)
      .attr('y', 22)
      .attr('fill', '#FFFFFF')
      .attr('font-size', '13px')
      .attr('font-weight', '700')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text((d) => `${d.port.label} · ${d.cableCoreCount}F`);

    ponGroups
      .append('text')
      .attr('x', NODE_DIMENSIONS.ponW - 12)
      .attr('y', 22)
      .attr('text-anchor', 'end')
      .attr('fill', (d) => (d.port.status === 'Up' ? '#34D399' : '#FB7185'))
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text((d) => d.port.status.toUpperCase());

    ponGroups
      .append('text')
      .attr('x', 12)
      .attr('y', 42)
      .attr('fill', '#B8B1DE')
      .attr('font-size', '11px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text(
        (d) =>
          `${d.port.slotPort} · TX ${
            d.port.txPowerDbm !== null ? `${d.port.txPowerDbm.toFixed(1)} dBm` : 'N/A'
          }`
      );

    ponGroups
      .append('text')
      .attr('x', 12)
      .attr('y', 60)
      .attr('fill', (d) => (d.faultCoreCount > 0 ? '#FBBF24' : '#38BDF8'))
      .attr('font-size', '10.5px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text(
        (d) =>
          `${d.usedCoreCount}/${d.cableCoreCount} Cores · ${d.onuCount} ONUs${
            d.faultCoreCount > 0 ? ` · ${d.faultCoreCount} Alert` : ''
          }`
      );

    // 2. Physical Fiber Core Nodes
    const coreGroups = nodesLayer
      .selectAll<SVGGElement, CoreNodeData>('g.core-node')
      .data(schematicGraph.coreNodes, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', 'schematic-node core-node')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .on('mouseenter', (_, d) => applyFocusFilter({ type: 'core', coreKey: d.id }))
      .on('mouseleave', () => applyFocusFilter(getSelectionFocus(selectedTarget)))
      .on('click', (event, d) => {
        event.stopPropagation();
        setSelectedTarget({ kind: 'core', ponPortId: d.ponPortId, coreNumber: d.coreNumber });
      });

    coreGroups
      .append('rect')
      .attr('width', NODE_DIMENSIONS.coreW)
      .attr('height', NODE_DIMENSIONS.coreH)
      .attr('rx', 8)
      .attr('fill', (d) => (d.state === 'spare' ? '#100B2A' : '#17113E'))
      .attr('stroke', (d) => {
        if (
          selectedTarget?.kind === 'core' &&
          selectedTarget.ponPortId === d.ponPortId &&
          selectedTarget.coreNumber === d.coreNumber
        ) {
          return '#22D3EE';
        }
        if (d.state === 'critical') return '#F43F5E';
        if (d.state === 'warning' || d.hasCollision) return '#F59E0B';
        if (d.state === 'spare') return '#292259';
        return d.color.borderHex;
      })
      .attr('stroke-width', (d) =>
        selectedTarget?.kind === 'core' &&
        selectedTarget.ponPortId === d.ponPortId &&
        selectedTarget.coreNumber === d.coreNumber
          ? 2.2
          : d.state === 'critical'
          ? 1.8
          : 1.3
      )
      .attr('stroke-dasharray', (d) => (d.state === 'spare' ? '4 3' : null));

    // TIA-598-A Physical Fiber Strand Color Swatch
    coreGroups
      .append('rect')
      .attr('x', 9)
      .attr('y', 10)
      .attr('width', 14)
      .attr('height', 26)
      .attr('rx', 4)
      .attr('fill', (d) => d.color.hex)
      .attr('stroke', (d) => d.color.borderHex)
      .attr('stroke-width', 1.2);

    // Core # + Color Name
    coreGroups
      .append('text')
      .attr('x', 31)
      .attr('y', 20)
      .attr('fill', (d) => (d.state === 'spare' ? '#9E97C8' : '#FFFFFF'))
      .attr('font-size', '11.5px')
      .attr('font-weight', '700')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text((d) => `C#${d.coreNumber} ${d.color.nameEn} (${d.color.nameBn})`);

    // Sub-meta: Tube + Utilization
    coreGroups
      .append('text')
      .attr('x', 31)
      .attr('y', 36)
      .attr('fill', (d) =>
        d.state === 'critical'
          ? '#FDA4AF'
          : d.hasCollision
          ? '#FCD34D'
          : d.state === 'warning'
          ? '#FCD34D'
          : d.state === 'spare'
          ? '#6E689B'
          : '#9E97C8'
      )
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text((d) => {
        if (d.traces.length === 0) return `Tube ${d.tubeNumber} · SPARE CORE`;
        const splitTag = d.hasCollision
          ? ' · COLLISION'
          : d.isShared
          ? ` · ${d.splitterNames[0] || 'SPLIT'}`
          : '';
        const faultTag = d.state === 'critical' ? ' · LOS/CUT' : d.state === 'warning' ? ' · WARN' : '';
        return `T${d.tubeNumber} · ${d.traces.length} ONU${splitTag}${faultTag}`;
      });

    // 3. TJ / Splitter Nodes
    const tjGroups = nodesLayer
      .selectAll<SVGGElement, TjNodeData>('g.tj-node')
      .data(schematicGraph.tjNodes, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', 'schematic-node tj-node')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .on('mouseenter', (_, d) => applyFocusFilter({ type: 'tj', tjKey: d.id }))
      .on('mouseleave', () => applyFocusFilter(getSelectionFocus(selectedTarget)))
      .on('click', (event, d) => {
        event.stopPropagation();
        setSelectedTarget({ kind: 'tj', tjNodeId: d.id });
      });

    tjGroups
      .append('rect')
      .attr('width', NODE_DIMENSIONS.tjW)
      .attr('height', NODE_DIMENSIONS.tjH)
      .attr('rx', 8)
      .attr('fill', '#15103B')
      .attr('stroke', (d) => {
        if (selectedTarget?.kind === 'tj' && selectedTarget.tjNodeId === d.id) return '#22D3EE';
        return d.hasFault ? '#F59E0B' : '#352C75';
      })
      .attr('stroke-width', (d) =>
        selectedTarget?.kind === 'tj' && selectedTarget.tjNodeId === d.id ? 2.2 : 1.3
      );

    tjGroups
      .append('text')
      .attr('x', 11)
      .attr('y', 20)
      .attr('fill', '#FFFFFF')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text((d) =>
        d.tjBoxName.length > 26 ? `${d.tjBoxName.slice(0, 24)}…` : d.tjBoxName
      );

    tjGroups
      .append('text')
      .attr('x', 11)
      .attr('y', 38)
      .attr('fill', (d) => (d.hasFault ? '#FCD34D' : '#9E97C8'))
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text(
        (d) =>
          `${d.distanceMeters}m · -${d.spliceLossDb.toFixed(2)} dB${
            d.splitterLabel ? ` · ${d.splitterLabel}` : ''
          }`
      );

    // 4. ONU Endpoint Nodes
    const onuGroups = nodesLayer
      .selectAll<SVGGElement, OnuNodeData>('g.onu-node')
      .data(schematicGraph.onuNodes, (d) => d.id)
      .enter()
      .append('g')
      .attr('class', 'schematic-node onu-node')
      .attr('transform', (d) => `translate(${d.x}, ${d.y})`)
      .style('cursor', 'pointer')
      .on('mouseenter', (_, d) =>
        applyFocusFilter({
          type: 'onu',
          onuId: d.id,
          coreKey: `${d.ponPortId}::${d.coreNumber}`,
          tjKey: d.tjNodeId,
        })
      )
      .on('mouseleave', () => applyFocusFilter(getSelectionFocus(selectedTarget)))
      .on('click', (event, d) => {
        event.stopPropagation();
        setSelectedTarget({ kind: 'onu', onuId: d.id });
      });

    onuGroups
      .append('rect')
      .attr('width', NODE_DIMENSIONS.onuW)
      .attr('height', NODE_DIMENSIONS.onuH)
      .attr('rx', 8)
      .attr('fill', '#140F38')
      .attr('stroke', (d) => {
        if (selectedTarget?.kind === 'onu' && selectedTarget.onuId === d.id) return '#22D3EE';
        if (d.state === 'critical') return '#F43F5E';
        if (d.state === 'warning') return '#F59E0B';
        return '#2F276B';
      })
      .attr('stroke-width', (d) =>
        selectedTarget?.kind === 'onu' && selectedTarget.onuId === d.id ? 2.2 : 1.3
      );

    // Drop Core Swatch
    onuGroups
      .append('circle')
      .attr('cx', 16)
      .attr('cy', 23)
      .attr('r', 5.5)
      .attr('fill', (d) => d.trace.dropCoreColor.hex)
      .attr('stroke', (d) => d.trace.dropCoreColor.borderHex)
      .attr('stroke-width', 1.2);

    onuGroups
      .append('text')
      .attr('x', 28)
      .attr('y', 19)
      .attr('fill', '#FFFFFF')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text((d) => {
        const label = `${d.trace.customerName}`;
        return label.length > 23 ? `${label.slice(0, 21)}…` : label;
      });

    onuGroups
      .append('text')
      .attr('x', 28)
      .attr('y', 36)
      .attr('fill', (d) =>
        d.state === 'critical'
          ? '#FDA4AF'
          : d.state === 'warning'
          ? '#FCD34D'
          : '#34D399'
      )
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .text((d) => {
        const rx =
          d.onu.rxPowerDbm !== null ? `${d.onu.rxPowerDbm.toFixed(1)} dBm` : d.onu.status;
        return `#${d.onu.onuIndex} · ${rx} · ${Math.round(d.onu.distanceKm * 1000)}m`;
      });

    // Click background to clear selection highlight
    svg.on('click', () => {
      setSelectedTarget(null);
    });

    // Attach D3 zoom & pan behavior
    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.32, 2.2])
      .on('zoom', (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        currentTransformRef.current = event.transform;
        zoomLayer.attr('transform', event.transform.toString());
        setZoomPercent(Math.round(event.transform.k * 100));
      });

    zoomBehaviorRef.current = zoomBehavior;
    svg.call(zoomBehavior);

    // Restore or auto-fit transform
    const containerEl = containerRef.current;
    if (
      currentTransformRef.current.k === 1 &&
      currentTransformRef.current.x === 0 &&
      currentTransformRef.current.y === 0 &&
      containerEl
    ) {
      const availW = Math.max(320, containerEl.clientWidth - 16);
      const scale = Math.max(0.45, Math.min(1, (availW / schematicGraph.width) * 0.96));
      const tx = Math.max(10, (availW - schematicGraph.width * scale) / 2);
      const initT = d3.zoomIdentity.translate(tx, 10).scale(scale);
      currentTransformRef.current = initT;
      svg.call(zoomBehavior.transform, initT);
    } else {
      svg.call(zoomBehavior.transform, currentTransformRef.current);
    }

    // Apply current selection focus immediately
    applyFocusFilter(getSelectionFocus(selectedTarget));
  }, [schematicGraph, selectedTarget]);

  // Inspector resolved target
  const inspectorContent = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === 'pon') {
      const node = schematicGraph.ponLookup.get(selectedTarget.ponPortId);
      if (!node) return null;
      const cores = schematicGraph.coreNodes.filter((c) => c.ponPortId === node.id);
      return { kind: 'pon' as const, node, cores };
    }
    if (selectedTarget.kind === 'core') {
      const key = `${selectedTarget.ponPortId}::${selectedTarget.coreNumber}`;
      const node = schematicGraph.coreLookup.get(key);
      if (!node) return null;
      return { kind: 'core' as const, node };
    }
    if (selectedTarget.kind === 'tj') {
      const node = schematicGraph.tjLookup.get(selectedTarget.tjNodeId);
      if (!node) return null;
      return { kind: 'tj' as const, node };
    }
    const node = schematicGraph.onuLookup.get(selectedTarget.onuId);
    if (!node) return null;
    return { kind: 'onu' as const, node };
  }, [selectedTarget, schematicGraph]);

  const utilizationPct =
    schematicGraph.stats.totalPhysicalCores > 0
      ? Math.round(
          (schematicGraph.stats.totalUtilizedCores / schematicGraph.stats.totalPhysicalCores) * 100
        )
      : 0;

  if (ponPorts.length === 0) {
    return (
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-8 text-center">
        <Cable className="w-8 h-8 text-cyan-400 mx-auto mb-2 opacity-80" />
        <h3 className="text-sm font-semibold text-white">No PON Ports Available</h3>
        <p className="text-xs text-[#9E97C8] mt-1">
          Configure or sync an OLT with GPON/EPON PON ports to inspect physical fiber core distribution.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Controls Bar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-cyan-300 shrink-0" />
              <h2 className="text-sm font-semibold text-white">
                Fiber Cable Core Distribution Schematic (D3.js)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              Interactive audit mapping selected OLT PON ports to TIA-598-A physical trunk cores, buffer tubes, TJ/splitter hubs, and subscriber ONUs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenCableRoutes && (
              <button
                type="button"
                onClick={onOpenCableRoutes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#110C2E] border border-[#342B75] hover:border-cyan-400/50 text-xs font-medium text-[#D6D1F0] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cable className="w-3.5 h-3.5 text-emerald-400" />
                <span>Edit Cable Routes</span>
              </button>
            )}
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#110C2E] border border-[#342B75] p-1">
              <button
                type="button"
                onClick={() => handleZoomBy(1.22)}
                title="Zoom In"
                className="p-1.5 rounded hover:bg-[#241C5C] text-[#C4BEE8] hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-mono tabular-nums text-[#9E97C8] min-w-[44px] text-center">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={() => handleZoomBy(0.82)}
                title="Zoom Out"
                className="p-1.5 rounded hover:bg-[#241C5C] text-[#C4BEE8] hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitSchematicToViewport}
                title="Fit Schematic"
                className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#241C5C] text-[11px] text-[#C4BEE8] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Fit</span>
              </button>
            </div>
          </div>
        </div>

        {/* PON Port Multi-Selector + Audit Filters + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#28205C]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8] mr-1">
              PON Scope:
            </span>
            <button
              type="button"
              onClick={handleSelectAllPons}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedPonIds.length === ponPorts.length
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                  : 'bg-[#110C2E] border-[#2E2569] text-[#9E97C8] hover:text-white'
              }`}
            >
              All ({ponPorts.length})
            </button>
            {ponPorts.map((pon) => {
              const selected = selectedPonIds.includes(pon.id);
              const coreCap = getConfiguredPonCableCoreCount(pon, pon.id);
              const ponOnuCount = (allTracesByPon.get(pon.id) || []).length;
              const ponFaults = (allTracesByPon.get(pon.id) || []).filter(
                (t) => t.faultSeverity !== 'Healthy'
              ).length;
              return (
                <button
                  key={pon.id}
                  type="button"
                  onClick={() => handleTogglePon(pon.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[#2A2166] border-violet-400/60 text-white'
                      : 'bg-[#110C2E] border-[#28205C] text-[#8E87BA] hover:text-white'
                  }`}
                >
                  <span className="font-semibold">{pon.label}</span>
                  <span className="text-[#9E97C8]">{coreCap}F</span>
                  <span className="text-cyan-300">{ponOnuCount}</span>
                  {ponFaults > 0 && (
                    <span className="text-amber-300 font-semibold">!{ponFaults}</span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={handleSelectFaultPons}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#110C2E] border border-[#2E2569] hover:border-amber-400/50 text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Faulted Only
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#110C2E] border border-[#2B2261] p-0.5">
              {(
                [
                  { id: 'all', label: 'All Cores' },
                  { id: 'active', label: 'Active' },
                  { id: 'spare', label: 'Spare' },
                  { id: 'faults', label: 'Faults / LOS' },
                  { id: 'shared', label: 'Shared' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAuditFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    auditFilter === tab.id
                      ? 'bg-[#2A2166] text-white'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8D86B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter core, TJ, ONU..."
                className="w-48 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-7 py-1 text-xs text-white placeholder-[#7D76AA] focus:outline-none focus:border-cyan-400/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8D86B8] hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Audit Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8]">
            Trunk Core Capacity
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-white">
              {schematicGraph.stats.totalUtilizedCores}/{schematicGraph.stats.totalPhysicalCores}
            </span>
            <span className="text-xs font-mono tabular-nums text-cyan-300">
              {utilizationPct}% Utilized
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8]">
            Spare Dark Cores
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-300">
              {schematicGraph.stats.totalSpareCores}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#9E97C8]">
              {activePonPorts.length} PONs Selected
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8]">
            Shared / Collision Cores
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-lg font-bold font-mono tabular-nums ${
                schematicGraph.stats.totalCollisionCores > 0
                  ? 'text-amber-300'
                  : 'text-white'
              }`}
            >
              {schematicGraph.stats.totalSharedCores}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#9E97C8]">
              {schematicGraph.stats.totalCollisionCores > 0
                ? `${schematicGraph.stats.totalCollisionCores} Unsplit`
                : `${schematicGraph.stats.totalMappedOnus} ONUs Mapped`}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8]">
            Fault / LOS Cores
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-lg font-bold font-mono tabular-nums ${
                schematicGraph.stats.totalFaultCores > 0 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {schematicGraph.stats.totalFaultCores}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#9E97C8]">
              {schematicGraph.stats.totalFaultCores > 0 ? 'Requires Audit' : 'All Clear'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Schematic + Contextual Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            inspectorContent ? 'xl:col-span-8' : 'xl:col-span-12'
          } rounded-xl bg-[#0D0924] border border-[#2C2366] overflow-hidden`}
        >
          {schematicGraph.coreNodes.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Layers className="w-8 h-8 text-[#8D86B8] mx-auto" />
              <div className="text-sm font-semibold text-white">
                No Fiber Cores Match Current Audit Filter
              </div>
              <p className="text-xs text-[#9E97C8] max-w-md mx-auto">
                Adjust the selected PON ports, clear the search term, or reset the audit filter to inspect all physical fiber strands.
              </p>
              <button
                type="button"
                onClick={() => {
                  setAuditFilter('all');
                  setSearchQuery('');
                  handleSelectAllPons();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#41368C] text-xs font-medium text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Audit Filters</span>
              </button>
            </div>
          ) : (
            <div
              ref={containerRef}
              className="relative w-full h-[540px] sm:h-[600px] select-none"
            >
              <svg
                ref={svgRef}
                className="w-full h-full block touch-none"
                role="img"
                aria-label="D3.js Fiber Cable Core Distribution Schematic"
              />
            </div>
          )}

          {/* Schematic Legend Footer */}
          <div className="border-t border-[#231C54] bg-[#130E34] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#9E97C8]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-5 h-0.5 bg-cyan-400 inline-block" />
                <span>Healthy Active Core (TIA-598 Color)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-5 h-0.5 border-t-2 border-dashed border-rose-500 inline-block" />
                <span>LOS / Fiber Cut</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-5 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />
                <span>Weak Signal / Core Collision</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-5 h-0.5 border-t border-dashed border-slate-500 inline-block" />
                <span>Spare / Dark Fiber</span>
              </span>
            </div>
            <span className="font-mono text-[10px] text-[#8E87BA]">
              Drag to pan · Scroll to zoom · Click any node to audit
            </span>
          </div>
        </div>

        {/* Right Contextual Inspector */}
        {inspectorContent && (
          <div className="xl:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#28205C]">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                  {inspectorContent.kind === 'pon'
                    ? 'PON SFP Trunk Audit'
                    : inspectorContent.kind === 'core'
                    ? 'Physical Fiber Core Audit'
                    : inspectorContent.kind === 'tj'
                    ? 'TJ / Splitter Node Audit'
                    : 'ONU Optical Line Audit'}
                </div>
                <h3 className="text-sm font-semibold text-white mt-0.5">
                  {inspectorContent.kind === 'pon'
                    ? `${inspectorContent.node.port.label} (${inspectorContent.node.port.slotPort})`
                    : inspectorContent.kind === 'core'
                    ? `${inspectorContent.node.ponPortId} · Core #${inspectorContent.node.coreNumber} (${inspectorContent.node.color.nameEn})`
                    : inspectorContent.kind === 'tj'
                    ? inspectorContent.node.tjBoxName
                    : inspectorContent.node.trace.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTarget(null)}
                className="p-1 rounded-md text-[#9E97C8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                aria-label="Close inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectorContent.kind === 'pon' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">SFP TX Power</div>
                    <div className="text-white font-semibold mt-0.5">
                      {inspectorContent.node.port.txPowerDbm !== null
                        ? `${inspectorContent.node.port.txPowerDbm.toFixed(2)} dBm`
                        : 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">Trunk Utilization</div>
                    <div className="text-cyan-300 font-semibold mt-0.5">
                      {inspectorContent.node.usedCoreCount}/{inspectorContent.node.cableCoreCount} Cores
                    </div>
                  </div>
                </div>

                {onChangePonCableCores && (
                  <div>
                    <label className="block text-[11px] text-[#B5AFDA] mb-1.5">
                      Configured Fiber Cable Core Count
                    </label>
                    <div className="grid grid-cols-6 gap-1">
                      {FIBER_CABLE_CORE_OPTIONS.map((cap) => (
                        <button
                          key={cap}
                          type="button"
                          onClick={() =>
                            onChangePonCableCores(inspectorContent.node.port.id, cap)
                          }
                          className={`py-1.5 rounded-md font-mono text-[11px] font-semibold border cursor-pointer ${
                            inspectorContent.node.cableCoreCount === cap
                              ? 'bg-cyan-500/25 border-cyan-400 text-white'
                              : 'bg-[#110C2E] border-[#2E2569] text-[#9E97C8] hover:text-white'
                          }`}
                        >
                          {cap}F
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#C4BEE8]">
                    Core Allocation ({inspectorContent.cores.length})
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
                    {inspectorContent.cores.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelectedTarget({
                            kind: 'core',
                            ponPortId: c.ponPortId,
                            coreNumber: c.coreNumber,
                          })
                        }
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#28205C] hover:border-cyan-400/50 text-left cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-sm border shrink-0"
                            style={{ backgroundColor: c.color.hex, borderColor: c.color.borderHex }}
                          />
                          <span className="font-mono text-white">
                            #{c.coreNumber} {c.color.nameEn}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-[#9E97C8]">
                          {c.traces.length === 0 ? 'Spare' : `${c.traces.length} ONU`}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {inspectorContent.kind === 'core' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-3 rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                  <div
                    className="w-6 h-10 rounded border shrink-0"
                    style={{
                      backgroundColor: inspectorContent.node.color.hex,
                      borderColor: inspectorContent.node.color.borderHex,
                    }}
                  />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">
                      Buffer Tube #{inspectorContent.node.tubeNumber} ({inspectorContent.node.tubeColor.nameEn}) · Core #{inspectorContent.node.coreNumber}
                    </div>
                    <div className="text-[11px] text-[#9E97C8] font-mono">
                      TIA-598-A: {inspectorContent.node.color.nameEn} / {inspectorContent.node.color.nameBn} · {inspectorContent.node.cableCoreCount}F Trunk
                    </div>
                  </div>
                </div>

                {inspectorContent.node.hasCollision && (
                  <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-400/35 p-2.5 text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      Multiple ONUs are mapped to Core #{inspectorContent.node.coreNumber} without an assigned optical splitter. Verify splitter configuration or separate feeder cores.
                    </div>
                  </div>
                )}

                {inspectorContent.node.traces.length === 0 ? (
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 text-[#9E97C8]">
                    <div className="flex items-center gap-2 text-emerald-300 font-medium mb-1">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Available Spare Core</span>
                    </div>
                    Core #{inspectorContent.node.coreNumber} ({inspectorContent.node.color.nameEn}) is unassigned and ready for new FTTH drop or splitter expansion.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#C4BEE8]">
                      Mapped ONUs on Core #{inspectorContent.node.coreNumber} ({inspectorContent.node.traces.length})
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                      {inspectorContent.node.traces.map((t) => {
                        const o = onuById.get(t.onuId);
                        return (
                          <div
                            key={t.onuId}
                            className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedTarget({ kind: 'onu', onuId: t.onuId })}
                                className="font-medium text-white hover:text-cyan-300 truncate text-left cursor-pointer"
                              >
                                {t.customerName}
                              </button>
                              <span
                                className={`font-mono tabular-nums text-[11px] ${
                                  t.faultSeverity === 'Critical'
                                    ? 'text-rose-400'
                                    : t.faultSeverity === 'Warning'
                                    ? 'text-amber-300'
                                    : 'text-emerald-300'
                                }`}
                              >
                                {o?.rxPowerDbm !== null && o?.rxPowerDbm !== undefined
                                  ? `${o.rxPowerDbm.toFixed(2)} dBm`
                                  : o?.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#9E97C8] font-mono">
                              {t.feederTjName} · {t.opticalAnalysis.cableLengthMeters}m
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {inspectorContent.kind === 'tj' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">Distance</div>
                    <div className="text-white font-semibold mt-0.5">
                      {inspectorContent.node.distanceMeters} m
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">Splice Loss</div>
                    <div className="text-cyan-300 font-semibold mt-0.5">
                      -{inspectorContent.node.spliceLossDb.toFixed(2)} dB
                    </div>
                  </div>
                </div>

                {inspectorContent.node.splitterLabel && (
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 font-mono text-[#D6D1F0]">
                    Splitter: {inspectorContent.node.splitterLabel}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#C4BEE8]">
                    Downstream ONUs ({inspectorContent.node.traces.length})
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {inspectorContent.node.traces.map((t) => {
                      const o = onuById.get(t.onuId);
                      return (
                        <button
                          key={t.onuId}
                          type="button"
                          onClick={() => setSelectedTarget({ kind: 'onu', onuId: t.onuId })}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#110C2E] border border-[#28205C] hover:border-cyan-400/50 text-left cursor-pointer"
                        >
                          <span className="truncate text-white font-medium">{t.customerName}</span>
                          <span className="font-mono tabular-nums text-[11px] text-cyan-300 shrink-0 ml-2">
                            {o?.rxPowerDbm !== null && o?.rxPowerDbm !== undefined
                              ? `${o.rxPowerDbm.toFixed(1)} dBm`
                              : o?.status}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {inspectorContent.kind === 'onu' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">ONU RX Power</div>
                    <div
                      className={`font-semibold mt-0.5 ${
                        inspectorContent.node.state === 'critical'
                          ? 'text-rose-400'
                          : inspectorContent.node.state === 'warning'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {inspectorContent.node.onu.rxPowerDbm !== null
                        ? `${inspectorContent.node.onu.rxPowerDbm.toFixed(2)} dBm`
                        : inspectorContent.node.onu.status}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10px] text-[#9E97C8]">Optical Distance</div>
                    <div className="text-white font-semibold mt-0.5">
                      {inspectorContent.node.trace.opticalAnalysis.cableLengthMeters} m
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E97C8]">
                    End-to-End Fiber Core Trace
                  </div>
                  <div className="text-[11px] font-mono text-[#E2DEFA] leading-relaxed">
                    {inspectorContent.node.trace.coreToCoreSummary}
                  </div>
                </div>

                <div
                  className={`rounded-lg border p-3 space-y-1 ${
                    inspectorContent.node.state === 'critical'
                      ? 'bg-rose-500/10 border-rose-400/35 text-rose-200'
                      : inspectorContent.node.state === 'warning'
                      ? 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                      : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                  }`}
                >
                  <div className="font-semibold">{inspectorContent.node.trace.faultTagBn}</div>
                  <div className="text-[11px] opacity-90">
                    {inspectorContent.node.trace.faultReasonBn}
                  </div>
                  <div className="text-[11px] opacity-80 pt-0.5">
                    {inspectorContent.node.trace.recommendedActionBn}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {onInspectLine && (
                    <button
                      type="button"
                      onClick={() => onInspectLine(inspectorContent.node.onu)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#41368C] text-white font-medium cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-cyan-300" />
                      <span>Inspect Line</span>
                    </button>
                  )}
                  {onOpenAuditForOnu && (
                    <button
                      type="button"
                      onClick={() => onOpenAuditForOnu(inspectorContent.node.onu.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>TJ &amp; OTDR Audit</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact TIA-598-A Reference Strip */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Server className="w-3.5 h-3.5 text-cyan-300" />
            <span>TIA-598-A Physical Fiber Color Code Standard (12 Cores / Buffer Tube)</span>
          </div>
          <span className="text-[11px] font-mono text-[#9E97C8]">
            Tube 1: #1–#12 · Tube 2: #13–#24
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
          {TIA_FIBER_COLORS.map((c) => (
            <div
              key={c.number}
              className="flex items-center gap-1.5 rounded-md bg-[#110C2E] border border-[#28205C] px-2 py-1 text-[11px]"
            >
              <span
                className="w-3 h-3 rounded-sm border shrink-0"
                style={{ backgroundColor: c.hex, borderColor: c.borderHex }}
              />
              <span className="font-mono text-white tabular-nums">#{c.number}</span>
              <span className="text-[#B8B1DE] truncate">{c.nameEn}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
