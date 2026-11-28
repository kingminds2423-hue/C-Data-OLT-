import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  Cable,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  GitBranch,
  Maximize2,
  Network,
  Radio,
  RotateCcw,
  Search,
  Server,
  WifiOff,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CustomerProfile,
  FiberSplitterUnit,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  OnuStatus,
} from '../types/olt';
import { buildCustomerOpticalCableTrace } from '../utils/fiberCoreMap';
import {
  PonModuleGraphNode,
  SplitterBranchNode,
  TgBoxNode,
  TgCustomerLineNode,
  buildPonTgGraphData,
} from '../utils/ponTgGraph';

interface NetworkTopologyMapProps {
  systemInfo?: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  fiberSplitters?: FiberSplitterUnit[];
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  onInspectSplitter?: (splitterId: string) => void;
}

type StatusFilter = 'All' | 'Online' | 'Faults' | 'WeakRx';

type SelectionTarget =
  | { kind: 'olt' }
  | { kind: 'pon'; ponPortId: string }
  | { kind: 'splitter'; ponPortId: string; tgId: string; branchId: string }
  | { kind: 'onu'; ponPortId: string; tgId: string; branchId: string; onuId: string };

interface PositionedSplitter {
  ponPortId: string;
  tg: TgBoxNode;
  branch: SplitterBranchNode;
  x: number;
  y: number;
  width: number;
  height: number;
  isCollapsed: boolean;
  hasFault: boolean;
  hasWeak: boolean;
  onus: PositionedOnu[];
  summaryCard: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
}

interface PositionedOnu {
  ponPortId: string;
  tgId: string;
  branchId: string;
  line: TgCustomerLineNode;
  coreColorHex: string;
  coreColorNameBn: string;
  coreNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  health: 'healthy' | 'weak' | 'critical';
}

interface PositionedPonLane {
  pon: PonModuleGraphNode;
  portObj: OltPort | null;
  x: number;
  y: number;
  width: number;
  height: number;
  laneTop: number;
  laneHeight: number;
  isCollapsed: boolean;
  splitters: PositionedSplitter[];
  totalBranches: number;
  hasCritical: boolean;
  hasWarning: boolean;
}

interface TopologyEdge {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  dashed: boolean;
  ponPortId: string;
  branchId?: string;
  onuId?: string;
  baseWidth: number;
}

const PAD_X = 28;
const PAD_Y = 28;

const X_OLT = PAD_X;
const W_OLT = 248;
const H_OLT = 224;

const X_PON = 352;
const W_PON = 246;
const H_PON = 120;

const X_SPLITTER = 678;
const W_SPLITTER = 266;
const H_SPLITTER = 122;

const X_ONU = 1024;
const W_ONU = 272;
const H_ONU = 76;

const GAP_ONU = 12;
const GAP_SPLITTER = 22;
const GAP_PON = 36;

function classifyOnuHealth(line: TgCustomerLineNode): 'healthy' | 'weak' | 'critical' {
  if (
    line.status === 'LOS' ||
    line.status === 'Offline' ||
    (line.rxPowerDbm !== null && line.rxPowerDbm < -27)
  ) {
    return 'critical';
  }
  if (
    line.status === 'Dying Gasp' ||
    (line.rxPowerDbm !== null && (line.rxPowerDbm < -25 || line.rxPowerDbm > -8))
  ) {
    return 'weak';
  }
  return 'healthy';
}

function getEdgeStroke(health: 'healthy' | 'weak' | 'critical' | 'down'): string {
  if (health === 'critical') return '#F43F5E';
  if (health === 'weak') return '#F59E0B';
  if (health === 'down') return '#64748B';
  return '#10B981';
}

function buildBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(36, (x2 - x1) * 0.52);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export const NetworkTopologyMap: React.FC<NetworkTopologyMapProps> = ({
  systemInfo,
  ports,
  onus,
  customers = [],
  fiberSplitters = [],
  onInspectLine,
  onOpenAuditForOnu,
  onInspectSplitter,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [collapsedPons, setCollapsedPons] = useState<Record<string, boolean>>({});
  const [collapsedSplitters, setCollapsedSplitters] = useState<Record<string, boolean>>({});
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [hoveredKey, setHoveredKey] = useState<{
    ponPortId?: string;
    branchId?: string;
    onuId?: string;
  } | null>(null);
  const [zoom, setZoom] = useState<number>(1);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragPanRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0, moved: false });

  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);
  const uplinkPorts = useMemo(
    () =>
      ports.filter(
        (p) => p.group === 'GE_SFP' || p.group === 'XGE' || p.group === 'GE_COPPER'
      ),
    [ports]
  );

  const portById = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ports) map.set(p.id, p);
    return map;
  }, [ports]);

  const rawGraphPons = useMemo(
    () => buildPonTgGraphData(onus, ponPorts, customers, fiberSplitters),
    [onus, ponPorts, customers, fiberSplitters]
  );

  // Filter PONs, TG Boxes, Splitters, and ONU connections
  const filteredGraphPons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return rawGraphPons
      .filter((pon) => ponFilter === 'All' || pon.ponPort === ponFilter)
      .map((pon) => {
        const ponMatchesQuery =
          q !== '' &&
          (pon.ponLabel.toLowerCase().includes(q) ||
            pon.ponPort.toLowerCase().includes(q) ||
            pon.description.toLowerCase().includes(q));

        const nextTgs: TgBoxNode[] = pon.tgs
          .map((tg) => {
            const tgMatchesQuery =
              q !== '' &&
              (tg.tgBox.toLowerCase().includes(q) || tg.areaLabel.toLowerCase().includes(q));

            const nextBranches: SplitterBranchNode[] = tg.branches
              .map((br) => {
                const branchMatchesQuery = q !== '' && br.ratio.toLowerCase().includes(q);
                const nextLines = br.lines.filter((ln) => {
                  const health = classifyOnuHealth(ln);
                  if (statusFilter === 'Online' && ln.status !== 'Online') return false;
                  if (statusFilter === 'Faults' && ln.status === 'Online') return false;
                  if (statusFilter === 'WeakRx' && health !== 'weak' && health !== 'critical') {
                    return false;
                  }
                  if (!q || ponMatchesQuery || tgMatchesQuery || branchMatchesQuery) return true;
                  return (
                    ln.name.toLowerCase().includes(q) ||
                    ln.memberId.toLowerCase().includes(q) ||
                    ln.mac.toLowerCase().includes(q) ||
                    ln.mobile.toLowerCase().includes(q) ||
                    ln.onu.name.toLowerCase().includes(q) ||
                    ln.onu.location.toLowerCase().includes(q)
                  );
                });

                return {
                  ...br,
                  lines: nextLines,
                };
              })
              .filter((br) => br.lines.length > 0);

            return {
              ...tg,
              branches: nextBranches,
            };
          })
          .filter((tg) => tg.branches.length > 0);

        return {
          ...pon,
          tgs: nextTgs,
        };
      })
      .filter((pon) => {
        if (q || statusFilter !== 'All') {
          const ponMatches =
            q !== '' &&
            statusFilter === 'All' &&
            (pon.ponLabel.toLowerCase().includes(q) ||
              pon.description.toLowerCase().includes(q));
          return ponMatches || pon.tgs.length > 0;
        }
        return true;
      });
  }, [rawGraphPons, ponFilter, statusFilter, searchQuery]);

  // Global infrastructure counters across currently visible topology
  const topologySummary = useMemo(() => {
    let splitterCount = 0;
    let onuCount = 0;
    let onlineOnus = 0;
    let faultOnus = 0;
    let weakOnus = 0;
    let totalDownMbps = 0;
    let totalUpMbps = 0;

    for (const pon of filteredGraphPons) {
      totalDownMbps += pon.downloadMbps;
      totalUpMbps += pon.uploadMbps;
      for (const tg of pon.tgs) {
        for (const br of tg.branches) {
          splitterCount += 1;
          for (const ln of br.lines) {
            onuCount += 1;
            if (ln.status === 'Online') onlineOnus += 1;
            else faultOnus += 1;
            const h = classifyOnuHealth(ln);
            if (h === 'weak') weakOnus += 1;
          }
        }
      }
    }

    const activeUplinks = uplinkPorts.filter((u) => u.status === 'Up');
    return {
      ponCount: filteredGraphPons.length,
      totalOltPorts: ports.length,
      activeUplinksCount: activeUplinks.length,
      splitterCount,
      onuCount,
      onlineOnus,
      faultOnus,
      weakOnus,
      totalDownMbps: Number(totalDownMbps.toFixed(1)),
      totalUpMbps: Number(totalUpMbps.toFixed(1)),
    };
  }, [filteredGraphPons, uplinkPorts, ports.length]);

  // Deterministic coordinate layout engine for OLT -> PON -> Splitter -> ONU graph
  const layout = useMemo(() => {
    const ponLanes: PositionedPonLane[] = [];
    const edges: TopologyEdge[] = [];

    let cursorY = PAD_Y + 14;
    let hasAnySplitter = false;
    let hasAnyOnu = false;

    for (const pon of filteredGraphPons) {
      const portObj = portById.get(pon.ponPort) || null;
      const isPonCollapsed = Boolean(collapsedPons[pon.ponPort]);

      const flatBranches: Array<{ tg: TgBoxNode; branch: SplitterBranchNode }> = [];
      for (const tg of pon.tgs) {
        for (const br of tg.branches) {
          flatBranches.push({ tg, branch: br });
        }
      }

      const laneTop = cursorY;
      const positionedSplitters: PositionedSplitter[] = [];
      let childCursorY = laneTop + 26; // room for PON lane header bar

      if (!isPonCollapsed && flatBranches.length > 0) {
        hasAnySplitter = true;
        for (const { tg, branch } of flatBranches) {
          const isSplitterCollapsed = Boolean(collapsedSplitters[branch.id]);
          const lineCount = branch.lines.length;
          let onuStackH = 0;

          if (lineCount > 0) {
            hasAnyOnu = true;
            onuStackH = isSplitterCollapsed
              ? H_ONU
              : lineCount * H_ONU + (lineCount - 1) * GAP_ONU;
          }

          const blockH = Math.max(H_SPLITTER, onuStackH);
          const splitterY = childCursorY + (blockH - H_SPLITTER) / 2;

          const positionedOnus: PositionedOnu[] = [];
          let summaryCard: PositionedSplitter['summaryCard'] = null;

          if (lineCount > 0) {
            if (isSplitterCollapsed) {
              summaryCard = {
                x: X_ONU,
                y: childCursorY + (blockH - H_ONU) / 2,
                width: W_ONU,
                height: H_ONU,
              };
            } else {
              const onuStartY = childCursorY + (blockH - onuStackH) / 2;
              branch.lines.forEach((line, idx) => {
                const trace = buildCustomerOpticalCableTrace(line.onu, portObj, line.customer);
                positionedOnus.push({
                  ponPortId: pon.ponPort,
                  tgId: tg.id,
                  branchId: branch.id,
                  line,
                  coreColorHex: trace.dropCoreColor.hex,
                  coreColorNameBn: trace.dropCoreColor.nameBn,
                  coreNumber: line.onu.fiberRoute?.splitterCoreNumber || trace.dropCoreNumber,
                  x: X_ONU,
                  y: onuStartY + idx * (H_ONU + GAP_ONU),
                  width: W_ONU,
                  height: H_ONU,
                  health: classifyOnuHealth(line),
                });
              });
            }
          }

          const hasFault = branch.losCount > 0;
          const hasWeak = branch.lines.some((l) => classifyOnuHealth(l) === 'weak');

          positionedSplitters.push({
            ponPortId: pon.ponPort,
            tg,
            branch,
            x: X_SPLITTER,
            y: splitterY,
            width: W_SPLITTER,
            height: H_SPLITTER,
            isCollapsed: isSplitterCollapsed,
            hasFault,
            hasWeak,
            onus: positionedOnus,
            summaryCard,
          });

          childCursorY += blockH + GAP_SPLITTER;
        }
        childCursorY -= GAP_SPLITTER;
      }

      const childrenSpan =
        positionedSplitters.length > 0 ? childCursorY - (laneTop + 26) : H_PON;
      const laneContentHeight = Math.max(H_PON, childrenSpan);
      const laneHeight = laneContentHeight + (positionedSplitters.length > 0 ? 34 : 20);
      const ponY = laneTop + (positionedSplitters.length > 0 ? 26 : 10) + (laneContentHeight - H_PON) / 2;

      const hasCritical =
        pon.status !== 'Up' || pon.losCount > 0 || positionedSplitters.some((s) => s.branch.onlineCount === 0 && s.branch.lines.length > 0);
      const hasWarning = !hasCritical && positionedSplitters.some((s) => s.hasWeak);

      ponLanes.push({
        pon,
        portObj,
        x: X_PON,
        y: ponY,
        width: W_PON,
        height: H_PON,
        laneTop,
        laneHeight,
        isCollapsed: isPonCollapsed,
        splitters: positionedSplitters,
        totalBranches: flatBranches.length,
        hasCritical,
        hasWarning,
      });

      cursorY = laneTop + laneHeight + GAP_PON;
    }

    const totalBottom = ponLanes.length > 0 ? cursorY - GAP_PON : PAD_Y + H_OLT;
    const totalContentHeight = Math.max(H_OLT, totalBottom - PAD_Y);
    const oltY = PAD_Y + (totalContentHeight - H_OLT) / 2;

    // Generate Bezier edges: OLT -> PON -> Splitter -> ONU
    const totalPons = ponLanes.length;
    ponLanes.forEach((lane, ponIdx) => {
      const exitY =
        totalPons <= 1
          ? oltY + H_OLT / 2
          : oltY + 38 + (ponIdx / (totalPons - 1)) * (H_OLT - 76);

      const ponDown = lane.pon.status !== 'Up';
      const ponStroke = ponDown
        ? getEdgeStroke('down')
        : lane.hasCritical
        ? '#F43F5E'
        : lane.hasWarning
        ? '#F59E0B'
        : '#22D3EE';

      edges.push({
        id: `olt-${lane.pon.ponPort}`,
        x1: X_OLT + W_OLT,
        y1: exitY,
        x2: lane.x,
        y2: lane.y + lane.height / 2,
        stroke: ponStroke,
        dashed: ponDown,
        ponPortId: lane.pon.ponPort,
        baseWidth: 2.5,
      });

      for (const sp of lane.splitters) {
        const spMassLos = sp.branch.lines.length > 0 && sp.branch.onlineCount === 0;
        const spStroke = spMassLos
          ? '#F43F5E'
          : sp.hasFault
          ? '#FB7185'
          : sp.hasWeak
          ? '#F59E0B'
          : '#38BDF8';

        edges.push({
          id: `pon-${lane.pon.ponPort}-sp-${sp.branch.id}`,
          x1: lane.x + lane.width,
          y1: lane.y + lane.height / 2,
          x2: sp.x,
          y2: sp.y + sp.height / 2,
          stroke: spStroke,
          dashed: spMassLos,
          ponPortId: lane.pon.ponPort,
          branchId: sp.branch.id,
          baseWidth: 2.1,
        });

        if (sp.summaryCard) {
          edges.push({
            id: `sp-${sp.branch.id}-summary`,
            x1: sp.x + sp.width,
            y1: sp.y + sp.height / 2,
            x2: sp.summaryCard.x,
            y2: sp.summaryCard.y + sp.summaryCard.height / 2,
            stroke: spMassLos ? '#F43F5E' : '#10B981',
            dashed: spMassLos,
            ponPortId: lane.pon.ponPort,
            branchId: sp.branch.id,
            baseWidth: 1.8,
          });
        } else {
          for (const onuNode of sp.onus) {
            edges.push({
              id: `sp-${sp.branch.id}-onu-${onuNode.line.onu.id}`,
              x1: sp.x + sp.width,
              y1: sp.y + sp.height / 2,
              x2: onuNode.x,
              y2: onuNode.y + onuNode.height / 2,
              stroke: getEdgeStroke(onuNode.health),
              dashed: onuNode.health === 'critical',
              ponPortId: lane.pon.ponPort,
              branchId: sp.branch.id,
              onuId: onuNode.line.onu.id,
              baseWidth: 1.7,
            });
          }
        }
      }
    });

    const rightEdge = hasAnyOnu
      ? X_ONU + W_ONU
      : hasAnySplitter
      ? X_SPLITTER + W_SPLITTER
      : X_PON + W_PON;

    return {
      oltNode: { x: X_OLT, y: oltY, width: W_OLT, height: H_OLT },
      ponLanes,
      edges,
      width: Math.max(960, rightEdge + PAD_X),
      height: Math.max(420, totalBottom + PAD_Y),
      rightEdge,
    };
  }, [filteredGraphPons, portById, collapsedPons, collapsedSplitters]);

  // Fit topology to container width helper
  const handleFitView = useCallback(() => {
    const el = viewportRef.current;
    if (!el) {
      setZoom(1);
      return;
    }
    const availableW = Math.max(320, el.clientWidth - 24);
    const ratio = availableW / layout.width;
    setZoom(Number(Math.min(1, Math.max(0.55, ratio)).toFixed(2)));
    el.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  }, [layout.width]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const availableW = el.clientWidth - 24;
    if (availableW > 0 && availableW < layout.width) {
      setZoom(Number(Math.min(1, Math.max(0.62, availableW / layout.width)).toFixed(2)));
    }
  }, [layout.width]);

  // Active path focus (hover overrides click if hovering, otherwise selection)
  const focusContext = useMemo(() => {
    if (hoveredKey) return hoveredKey;
    if (!selection || selection.kind === 'olt') return null;
    if (selection.kind === 'pon') return { ponPortId: selection.ponPortId };
    if (selection.kind === 'splitter') {
      return { ponPortId: selection.ponPortId, branchId: selection.branchId };
    }
    return {
      ponPortId: selection.ponPortId,
      branchId: selection.branchId,
      onuId: selection.onuId,
    };
  }, [hoveredKey, selection]);

  const isEdgeHighlighted = (edge: TopologyEdge): boolean => {
    if (!focusContext) return true;
    if (focusContext.onuId) {
      if (edge.onuId) return edge.onuId === focusContext.onuId;
      if (edge.branchId) return edge.branchId === focusContext.branchId;
      return edge.ponPortId === focusContext.ponPortId;
    }
    if (focusContext.branchId) {
      if (edge.branchId) return edge.branchId === focusContext.branchId;
      return edge.ponPortId === focusContext.ponPortId;
    }
    if (focusContext.ponPortId) {
      return edge.ponPortId === focusContext.ponPortId;
    }
    return true;
  };

  const togglePonCollapse = (ponId: string) => {
    setCollapsedPons((prev) => ({ ...prev, [ponId]: !prev[ponId] }));
  };

  const toggleSplitterCollapse = (branchId: string) => {
    setCollapsedSplitters((prev) => ({ ...prev, [branchId]: !prev[branchId] }));
  };

  const handleExpandAll = () => {
    setCollapsedPons({});
    setCollapsedSplitters({});
  };

  const handleCollapseSplitters = () => {
    const next: Record<string, boolean> = {};
    for (const pon of rawGraphPons) {
      for (const tg of pon.tgs) {
        for (const br of tg.branches) {
          next[br.id] = true;
        }
      }
    }
    setCollapsedSplitters(next);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setPonFilter('All');
    setStatusFilter('All');
    setCollapsedPons({});
    setCollapsedSplitters({});
  };

  // Drag-to-pan on empty canvas background
  const handleCanvasPointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    const el = viewportRef.current;
    if (!el) return;
    dragPanRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      moved: false,
    };
  };

  const handleCanvasPointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragPanRef.current.active || !viewportRef.current) return;
    const dx = e.clientX - dragPanRef.current.startX;
    const dy = e.clientY - dragPanRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragPanRef.current.moved = true;
    }
    viewportRef.current.scrollLeft = dragPanRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = dragPanRef.current.scrollTop - dy;
  };

  const handleCanvasPointerUp = () => {
    dragPanRef.current.active = false;
  };

  // Resolve Inspector target data
  const inspectedData = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'olt') return { kind: 'olt' as const };

    const ponNode = rawGraphPons.find((p) => p.ponPort === selection.ponPortId) || null;
    if (!ponNode) return null;
    const portObj = portById.get(ponNode.ponPort) || null;

    if (selection.kind === 'pon') {
      return { kind: 'pon' as const, ponNode, portObj };
    }

    const tgNode = ponNode.tgs.find((t) => t.id === selection.tgId) || null;
    const branchNode = tgNode?.branches.find((b) => b.id === selection.branchId) || null;
    if (!tgNode || !branchNode) return null;

    if (selection.kind === 'splitter') {
      return { kind: 'splitter' as const, ponNode, portObj, tgNode, branchNode };
    }

    const lineNode = branchNode.lines.find((l) => l.onu.id === selection.onuId) || null;
    if (!lineNode) return null;
    const trace = buildCustomerOpticalCableTrace(lineNode.onu, portObj, lineNode.customer);
    return {
      kind: 'onu' as const,
      ponNode,
      portObj,
      tgNode,
      branchNode,
      lineNode,
      trace,
    };
  }, [selection, rawGraphPons, portById]);

  return (
    <div className="space-y-4">
      {/* Top Infrastructure Toolbar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Network className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>Visual Network Topology Map (OLT · PON · Splitter · ONU)</span>
            </h2>
            <div className="text-xs text-[#9E97C8] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
              <span>{topologySummary.ponCount} PON Ports</span>
              <span aria-hidden="true">·</span>
              <span>{topologySummary.splitterCount} Splitters</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300">{topologySummary.onlineOnus} Online</span>
              <span aria-hidden="true">·</span>
              <span className={topologySummary.faultOnus > 0 ? 'text-rose-400' : 'text-[#9E97C8]'}>
                {topologySummary.faultOnus} Faults
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {topologySummary.totalDownMbps}↓ / {topologySummary.totalUpMbps}↑ Mbps
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setSelection((prev) => (prev?.kind === 'olt' ? null : { kind: 'olt' }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selection?.kind === 'olt'
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                  : 'bg-[#110C2E] border-[#2C2366] text-[#C4BEE8] hover:text-white'
              }`}
            >
              <Server className="w-3.5 h-3.5 text-cyan-300" />
              <span>OLT Ports ({topologySummary.totalOltPorts})</span>
            </button>

            <button
              type="button"
              onClick={handleExpandAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#2C2366] text-xs font-medium text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={handleCollapseSplitters}
              className="px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#2C2366] text-xs font-medium text-[#C4BEE8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Group ONUs
            </button>

            <div className="inline-flex items-center rounded-lg bg-[#110C2E] border border-[#2C2366] p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Number(Math.max(0.55, z - 0.1).toFixed(2)))}
                title="Zoom Out"
                aria-label="Zoom Out"
                className="p-1.5 rounded-md text-[#C4BEE8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-[11px] font-mono text-cyan-200 tabular-nums select-none">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Number(Math.min(1.35, z + 0.1).toFixed(2)))}
                title="Zoom In"
                aria-label="Zoom In"
                className="p-1.5 rounded-md text-[#C4BEE8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitView}
                title="Fit Topology to Screen"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#C4BEE8] hover:text-white hover:bg-white/[0.06] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Fit</span>
              </button>
            </div>
          </div>
        </div>

        {/* Search, PON Group Filter & Status Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#261E58]">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[210px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#8E86BE] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer, ONU, MAC, splitter, TG, or PON..."
                className="w-full rounded-lg bg-[#110C2E] border border-[#2C2366] pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#7D75AE] focus:outline-none focus:border-cyan-400"
              />
            </div>

            <select
              value={ponFilter}
              onChange={(e) => setPonFilter(e.target.value)}
              aria-label="Filter by PON Port"
              className="rounded-lg bg-[#110C2E] border border-[#2C2366] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="All">All PON Ports ({rawGraphPons.length})</option>
              {rawGraphPons.map((p) => (
                <option key={p.ponPort} value={p.ponPort}>
                  {p.ponLabel} ({p.slotPort}) · {p.totalOnus} ONUs
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2C2366]">
              {(
                [
                  { id: 'All', label: 'All' },
                  { id: 'Online', label: 'Online' },
                  { id: 'Faults', label: 'LOS / Offline' },
                  { id: 'WeakRx', label: 'Weak Rx' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === item.id
                      ? 'bg-[#2A2166] text-white'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Link Legend (Paired Color + Line Style) */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#B5AFDA]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-5 h-0.5 bg-cyan-400 inline-block" aria-hidden="true" />
              <span>PON Trunk</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-5 h-0.5 bg-emerald-400 inline-block" aria-hidden="true" />
              <span>Online Drop</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-5 h-0.5 bg-amber-400 inline-block" aria-hidden="true" />
              <span>Weak Rx / Power</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-5 border-t-2 border-dashed border-rose-500 inline-block"
                aria-hidden="true"
              />
              <span>LOS / Fault</span>
            </span>
          </div>
        </div>
      </div>

      {/* Main Split: Topology Canvas + Optional Node/Path Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            inspectedData ? 'lg:col-span-8' : 'lg:col-span-12'
          } rounded-xl bg-[#0D0926] border border-[#2C2366] overflow-hidden relative`}
        >
          {filteredGraphPons.length === 0 ? (
            <div className="h-[420px] flex flex-col items-center justify-center p-6 text-center space-y-3">
              <Network className="w-8 h-8 text-[#6E65A8]" />
              <div className="text-sm font-semibold text-white">
                {onus.length === 0
                  ? 'No OLT / ONU Connections Loaded'
                  : 'No Matching PON Ports or ONU Connections'}
              </div>
              <p className="text-xs text-[#9E97C8] max-w-md">
                {onus.length === 0
                  ? 'Sync your OLT or authorize ONUs in the Discovery tab to populate the visual fiber topology map.'
                  : 'Adjust your search term, PON port selector, or signal status filter to inspect nodes.'}
              </p>
              {(searchQuery || ponFilter !== 'All' || statusFilter !== 'All') && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2A2166] hover:bg-[#362B82] text-xs font-medium text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>
          ) : (
            <div
              ref={viewportRef}
              onMouseDown={handleCanvasPointerDown}
              onMouseMove={handleCanvasPointerMove}
              onMouseUp={handleCanvasPointerUp}
              onMouseLeave={handleCanvasPointerUp}
              className="overflow-auto max-h-[680px] min-h-[460px] cursor-grab active:cursor-grabbing select-none"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(99, 102, 241, 0.16) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            >
              {/* Scaled Canvas Wrapper */}
              <div
                style={{
                  width: Math.round(layout.width * zoom),
                  height: Math.round(layout.height * zoom),
                }}
                className="relative"
              >
                <div
                  style={{
                    width: layout.width,
                    height: layout.height,
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                  }}
                  className="relative"
                >
                  {/* Layer 0: PON Group Swimlane Containers */}
                  {layout.ponLanes.map((lane) => {
                    const isPonFocused =
                      focusContext?.ponPortId === lane.pon.ponPort;
                    return (
                      <div
                        key={`lane-${lane.pon.ponPort}`}
                        style={{
                          left: X_PON - 16,
                          top: lane.laneTop,
                          width: layout.rightEdge - (X_PON - 16) + 14,
                          height: lane.laneHeight,
                        }}
                        className={`absolute rounded-xl border transition-colors ${
                          isPonFocused
                            ? 'bg-[#171147]/80 border-cyan-400/55'
                            : 'bg-[#120D35]/60 border-[#28205C]/90'
                        }`}
                      >
                        <div className="px-3 py-1 flex items-center justify-between text-[11px] text-[#9E97C8]">
                          <span className="font-medium text-[#C4BEE8] truncate">
                            {lane.pon.ponLabel} Group · {lane.pon.slotPort}
                            {lane.portObj?.fiberSector ? ` · ${lane.portObj.fiberSector} Sector` : ''}
                            {' · '}
                            {lane.pon.description}
                          </span>
                          <span className="font-mono tabular-nums shrink-0 ml-2">
                            {lane.totalBranches} Splitters · {lane.pon.totalOnus} ONUs
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Layer 1: SVG Fiber Optic Curves */}
                  <svg
                    width={layout.width}
                    height={layout.height}
                    className="absolute inset-0 pointer-events-none"
                    aria-hidden="true"
                  >
                    {layout.edges.map((edge) => {
                      const highlighted = isEdgeHighlighted(edge);
                      const d = buildBezierPath(edge.x1, edge.y1, edge.x2, edge.y2);
                      return (
                        <g key={edge.id}>
                          <path
                            d={d}
                            fill="none"
                            stroke={edge.stroke}
                            strokeWidth={
                              focusContext && highlighted ? edge.baseWidth + 1.1 : edge.baseWidth
                            }
                            strokeDasharray={edge.dashed ? '6 4' : undefined}
                            strokeOpacity={focusContext ? (highlighted ? 0.96 : 0.16) : 0.72}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={edge.x2}
                            cy={edge.y2}
                            r={2.8}
                            fill={edge.stroke}
                            fillOpacity={focusContext ? (highlighted ? 1 : 0.2) : 0.85}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Layer 2A: OLT Chassis Root Node */}
                  <div
                    style={{
                      left: layout.oltNode.x,
                      top: layout.oltNode.y,
                      width: layout.oltNode.width,
                      height: layout.oltNode.height,
                    }}
                    className="absolute"
                  >
                    <button
                      type="button"
                      onClick={() => setSelection({ kind: 'olt' })}
                      className={`w-full h-full rounded-xl border p-3.5 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        selection?.kind === 'olt'
                          ? 'bg-[#201857] border-cyan-400'
                          : 'bg-[#181242] border-[#342B75] hover:border-cyan-400/70'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                            <Cpu className="w-4 h-4 shrink-0" />
                            <span className="truncate">
                              {systemInfo?.hostname || 'OLT'} · {systemInfo?.model || 'FD1204S-B0'}
                            </span>
                          </span>
                          <span className="text-[11px] font-mono font-semibold text-emerald-400 shrink-0">
                            Active
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums truncate">
                          {systemInfo?.mgmtIp || '103.158.206.4:6560'}
                        </div>
                      </div>

                      {/* Uplink & Chassis Summary */}
                      <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2 space-y-1 text-[11px]">
                        <div className="flex items-center justify-between text-[#C4BEE8]">
                          <span>Active Uplinks</span>
                          <span className="font-mono tabular-nums text-emerald-300 font-semibold">
                            {topologySummary.activeUplinksCount} / {uplinkPorts.length}
                          </span>
                        </div>
                        {uplinkPorts
                          .filter((u) => u.status === 'Up')
                          .slice(0, 2)
                          .map((u) => (
                            <div
                              key={u.id}
                              className="flex items-center justify-between font-mono text-[10.5px] text-[#9E97C8] tabular-nums"
                            >
                              <span className="truncate max-w-[110px]">
                                {u.label} ({u.speed})
                              </span>
                              <span className="text-cyan-300">
                                {u.rxMbps.toFixed(0)}↓ / {u.txMbps.toFixed(0)}↑M
                              </span>
                            </div>
                          ))}
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#B5AFDA] pt-1 border-t border-[#28205C]">
                        <span>{ponPorts.length} PON Ports</span>
                        <span>
                          {topologySummary.onlineOnus}/{topologySummary.onuCount} ONUs Up
                        </span>
                      </div>
                    </button>
                  </div>

                  {/* Layer 2B: PON Port Nodes, Splitters, and ONU Nodes */}
                  {layout.ponLanes.map((lane) => {
                    const isPonSelected =
                      selection?.kind === 'pon' && selection.ponPortId === lane.pon.ponPort;
                    const ponDimmed =
                      Boolean(focusContext) && focusContext?.ponPortId !== lane.pon.ponPort;
                    const ponUp = lane.pon.status === 'Up';

                    return (
                      <React.Fragment key={`nodes-${lane.pon.ponPort}`}>
                        {/* PON Port Card */}
                        <div
                          style={{
                            left: lane.x,
                            top: lane.y,
                            width: lane.width,
                            height: lane.height,
                          }}
                          className={`absolute transition-opacity ${
                            ponDimmed ? 'opacity-45' : 'opacity-100'
                          }`}
                          onMouseEnter={() => setHoveredKey({ ponPortId: lane.pon.ponPort })}
                          onMouseLeave={() => setHoveredKey(null)}
                        >
                          <div
                            className={`w-full h-full rounded-xl border p-3 flex flex-col justify-between transition-colors ${
                              isPonSelected
                                ? 'bg-[#21195C] border-cyan-400'
                                : !ponUp || lane.hasCritical
                                ? 'bg-[#1D1030] border-rose-500/50 hover:border-rose-400'
                                : lane.hasWarning
                                ? 'bg-[#1B153D] border-amber-500/45 hover:border-amber-400'
                                : 'bg-[#181242] border-[#342B75] hover:border-cyan-400/70'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelection({ kind: 'pon', ponPortId: lane.pon.ponPort })
                                }
                                className="text-left min-w-0 flex-1 cursor-pointer"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold text-white font-mono">
                                    {lane.pon.ponLabel}
                                  </span>
                                  <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                                    · {lane.pon.slotPort}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#B5AFDA] truncate mt-0.5">
                                  {lane.pon.description}
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`text-[11px] font-mono font-semibold ${
                                    ponUp ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {lane.pon.status}
                                </span>
                                {lane.totalBranches > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => togglePonCollapse(lane.pon.ponPort)}
                                    title={
                                      lane.isCollapsed
                                        ? 'Expand PON splitters & ONUs'
                                        : 'Collapse PON branch'
                                    }
                                    className="p-1 rounded bg-[#110C2E] border border-[#2C2366] text-[#C4BEE8] hover:text-white cursor-pointer"
                                  >
                                    {lane.isCollapsed ? (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setSelection({ kind: 'pon', ponPortId: lane.pon.ponPort })
                              }
                              className="text-left space-y-1 cursor-pointer"
                            >
                              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                                <span className="text-cyan-300">
                                  TX{' '}
                                  {lane.pon.txPowerDbm !== null
                                    ? `${lane.pon.txPowerDbm > 0 ? '+' : ''}${lane.pon.txPowerDbm.toFixed(2)} dBm`
                                    : 'N/A'}
                                </span>
                                <span className="text-[#C4BEE8]">
                                  {lane.pon.downloadMbps}↓ / {lane.pon.uploadMbps}↑M
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#28205C]">
                                <span className="text-emerald-300">
                                  {lane.pon.onlineCount} Online
                                  {lane.pon.losCount > 0 && (
                                    <span className="text-rose-400">
                                      {' '}
                                      · {lane.pon.losCount} Fault
                                    </span>
                                  )}
                                </span>
                                <span className="text-[#9E97C8]">
                                  {lane.totalBranches} Splitters
                                </span>
                              </div>
                            </button>
                          </div>
                        </div>

                        {/* Splitter Nodes inside this PON Lane */}
                        {lane.splitters.map((sp) => {
                          const isSpSelected =
                            selection?.kind === 'splitter' &&
                            selection.branchId === sp.branch.id;
                          const spDimmed =
                            Boolean(focusContext) &&
                            (focusContext?.ponPortId !== lane.pon.ponPort ||
                              (Boolean(focusContext?.branchId) &&
                                focusContext?.branchId !== sp.branch.id));
                          const spMassLos =
                            sp.branch.lines.length > 0 && sp.branch.onlineCount === 0;
                          const usagePct = Math.min(
                            100,
                            Math.round((sp.branch.lines.length / Math.max(1, sp.branch.capacity)) * 100)
                          );

                          return (
                            <React.Fragment key={sp.branch.id}>
                              <div
                                style={{
                                  left: sp.x,
                                  top: sp.y,
                                  width: sp.width,
                                  height: sp.height,
                                }}
                                className={`absolute transition-opacity ${
                                  spDimmed ? 'opacity-40' : 'opacity-100'
                                }`}
                                onMouseEnter={() =>
                                  setHoveredKey({
                                    ponPortId: lane.pon.ponPort,
                                    branchId: sp.branch.id,
                                  })
                                }
                                onMouseLeave={() => setHoveredKey(null)}
                              >
                                <div
                                  className={`w-full h-full rounded-xl border p-3 flex flex-col justify-between transition-colors ${
                                    isSpSelected
                                      ? 'bg-[#22195D] border-cyan-400'
                                      : spMassLos
                                      ? 'bg-[#23102F] border-rose-500/55 hover:border-rose-400'
                                      : sp.hasFault
                                      ? 'bg-[#191243] border-rose-400/45 hover:border-rose-300'
                                      : 'bg-[#15103B] border-[#31286E] hover:border-sky-400/70'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelection({
                                          kind: 'splitter',
                                          ponPortId: lane.pon.ponPort,
                                          tgId: sp.tg.id,
                                          branchId: sp.branch.id,
                                        })
                                      }
                                      className="flex items-start gap-2 text-left min-w-0 flex-1 cursor-pointer"
                                    >
                                      <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0 mt-0.5">
                                        <GitBranch className="w-3.5 h-3.5 text-sky-300" />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold text-white truncate">
                                          Splitter {sp.branch.ratio}
                                        </div>
                                        <div className="text-[11px] text-[#9E97C8] truncate">
                                          {sp.tg.tgBox}
                                        </div>
                                      </div>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => toggleSplitterCollapse(sp.branch.id)}
                                      title={
                                        sp.isCollapsed
                                          ? 'Show ONU drop connections'
                                          : 'Collapse ONU list'
                                      }
                                      className="p-1 rounded bg-[#110C2E] border border-[#2C2366] text-[#C4BEE8] hover:text-white cursor-pointer shrink-0"
                                    >
                                      {sp.isCollapsed ? (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelection({
                                        kind: 'splitter',
                                        ponPortId: lane.pon.ponPort,
                                        tgId: sp.tg.id,
                                        branchId: sp.branch.id,
                                      })
                                    }
                                    className="text-left space-y-1.5 cursor-pointer"
                                  >
                                    <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#C4BEE8]">
                                      <span>
                                        In {sp.branch.inputDbm > 0 ? '+' : ''}
                                        {sp.branch.inputDbm} → Out{' '}
                                        <strong className="text-cyan-300">
                                          {sp.branch.outputDbm > 0 ? '+' : ''}
                                          {sp.branch.outputDbm} dBm
                                        </strong>
                                      </span>
                                      <span className="text-amber-300">-{sp.branch.lossDb} dB</span>
                                    </div>

                                    {/* Port Utilization Bar */}
                                    <div className="space-y-1">
                                      <div className="w-full h-1.5 rounded-full bg-[#0C0822] overflow-hidden">
                                        <div
                                          className={`h-full rounded-full ${
                                            spMassLos
                                              ? 'bg-rose-500'
                                              : usagePct >= 90
                                              ? 'bg-amber-400'
                                              : 'bg-cyan-400'
                                          }`}
                                          style={{ width: `${usagePct}%` }}
                                        />
                                      </div>
                                      <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
                                        <span className="text-[#9E97C8]">
                                          {sp.branch.lines.length}/{sp.branch.capacity} Ports Used
                                        </span>
                                        <span
                                          className={
                                            spMassLos
                                              ? 'text-rose-400 font-semibold'
                                              : sp.hasFault
                                              ? 'text-rose-300'
                                              : 'text-emerald-300'
                                          }
                                        >
                                          {spMassLos
                                            ? 'Mass LOS'
                                            : `${sp.branch.onlineCount} OK${
                                                sp.branch.losCount > 0
                                                  ? ` / ${sp.branch.losCount} Fault`
                                                  : ''
                                              }`}
                                        </span>
                                      </div>
                                    </div>
                                  </button>
                                </div>
                              </div>

                              {/* Collapsed ONU Cluster Card OR Individual Connected ONU Nodes */}
                              {sp.summaryCard ? (
                                <div
                                  style={{
                                    left: sp.summaryCard.x,
                                    top: sp.summaryCard.y,
                                    width: sp.summaryCard.width,
                                    height: sp.summaryCard.height,
                                  }}
                                  className={`absolute transition-opacity ${
                                    spDimmed ? 'opacity-40' : 'opacity-100'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleSplitterCollapse(sp.branch.id)}
                                    className="w-full h-full rounded-xl bg-[#110C2E] border border-[#342B75] hover:border-cyan-400 p-3 text-left flex flex-col justify-between cursor-pointer transition-colors"
                                  >
                                    <div className="flex items-center justify-between text-xs font-semibold text-white">
                                      <span className="inline-flex items-center gap-1.5">
                                        <Radio className="w-3.5 h-3.5 text-cyan-300" />
                                        <span>{sp.branch.lines.length} Connected ONUs</span>
                                      </span>
                                      <span className="text-[11px] text-cyan-300">Expand</span>
                                    </div>
                                    <div className="text-[11px] font-mono tabular-nums text-[#9E97C8]">
                                      <span className="text-emerald-300">
                                        {sp.branch.onlineCount} Online
                                      </span>
                                      {' · '}
                                      <span
                                        className={
                                          sp.branch.losCount > 0
                                            ? 'text-rose-400'
                                            : 'text-[#9E97C8]'
                                        }
                                      >
                                        {sp.branch.losCount} LOS/Off
                                      </span>
                                      {' · '}Max {sp.branch.maxMeter} m
                                    </div>
                                  </button>
                                </div>
                              ) : (
                                sp.onus.map((onuNode) => {
                                  const isOnuSelected =
                                    selection?.kind === 'onu' &&
                                    selection.onuId === onuNode.line.onu.id;
                                  const onuDimmed =
                                    Boolean(focusContext) &&
                                    (focusContext?.ponPortId !== lane.pon.ponPort ||
                                      (Boolean(focusContext?.branchId) &&
                                        focusContext?.branchId !== sp.branch.id) ||
                                      (Boolean(focusContext?.onuId) &&
                                        focusContext?.onuId !== onuNode.line.onu.id));

                                  return (
                                    <div
                                      key={onuNode.line.onu.id}
                                      style={{
                                        left: onuNode.x,
                                        top: onuNode.y,
                                        width: onuNode.width,
                                        height: onuNode.height,
                                      }}
                                      className={`absolute transition-opacity ${
                                        onuDimmed ? 'opacity-35' : 'opacity-100'
                                      }`}
                                      onMouseEnter={() =>
                                        setHoveredKey({
                                          ponPortId: lane.pon.ponPort,
                                          branchId: sp.branch.id,
                                          onuId: onuNode.line.onu.id,
                                        })
                                      }
                                      onMouseLeave={() => setHoveredKey(null)}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSelection({
                                            kind: 'onu',
                                            ponPortId: lane.pon.ponPort,
                                            tgId: sp.tg.id,
                                            branchId: sp.branch.id,
                                            onuId: onuNode.line.onu.id,
                                          })
                                        }
                                        className={`w-full h-full rounded-xl border px-3 py-2 text-left flex flex-col justify-between transition-colors cursor-pointer ${
                                          isOnuSelected
                                            ? 'bg-[#21195C] border-cyan-400'
                                            : onuNode.health === 'critical'
                                            ? 'bg-[#20102A] border-rose-500/45 hover:border-rose-400'
                                            : onuNode.health === 'weak'
                                            ? 'bg-[#1D162F] border-amber-500/45 hover:border-amber-400'
                                            : 'bg-[#110C2E] border-[#2C2366] hover:border-emerald-400/65'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span
                                              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                                              style={{ backgroundColor: onuNode.coreColorHex }}
                                              title={`Core #${onuNode.coreNumber} (${onuNode.coreColorNameBn})`}
                                            />
                                            <span className="text-xs font-semibold text-white truncate">
                                              {onuNode.line.name}
                                            </span>
                                          </div>

                                          <span
                                            className={`inline-flex items-center gap-1 text-[10.5px] font-semibold shrink-0 ${
                                              onuNode.health === 'critical'
                                                ? 'text-rose-400'
                                                : onuNode.health === 'weak'
                                                ? 'text-amber-300'
                                                : 'text-emerald-400'
                                            }`}
                                          >
                                            {onuNode.health === 'critical' ? (
                                              <WifiOff className="w-3 h-3" />
                                            ) : onuNode.health === 'weak' ? (
                                              <AlertTriangle className="w-3 h-3" />
                                            ) : (
                                              <Activity className="w-3 h-3" />
                                            )}
                                            <span>{onuNode.line.status}</span>
                                          </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-[#9E97C8]">
                                          <span className="truncate">
                                            {onuNode.line.memberId} · Core #{onuNode.coreNumber}
                                          </span>
                                          <span
                                            className={`font-semibold shrink-0 ${
                                              onuNode.health === 'critical'
                                                ? 'text-rose-300'
                                                : onuNode.health === 'weak'
                                                ? 'text-amber-300'
                                                : 'text-emerald-300'
                                            }`}
                                          >
                                            {onuNode.line.rxPowerDbm !== null
                                              ? `${onuNode.line.rxPowerDbm.toFixed(2)} dBm`
                                              : 'LOS'}
                                          </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[#8A82BA]">
                                          <span className="truncate">{onuNode.line.mac}</span>
                                          <span className="shrink-0">
                                            {onuNode.line.meter} m · {onuNode.line.downloadMbps.toFixed(1)}↓M
                                          </span>
                                        </div>
                                      </button>
                                    </div>
                                  );
                                })
                              )}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Side Node & Path Inspector */}
        {inspectedData && (
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#28205C]">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-cyan-300">
                  {inspectedData.kind === 'olt'
                    ? 'OLT Chassis & Port Inventory'
                    : inspectedData.kind === 'pon'
                    ? 'PON Port Trunk Details'
                    : inspectedData.kind === 'splitter'
                    ? 'Optical Splitter Node'
                    : 'ONU Optical Connection Trace'}
                </div>
                <h3 className="text-sm font-bold text-white truncate mt-0.5">
                  {inspectedData.kind === 'olt'
                    ? `${systemInfo?.hostname || 'OLT'} · ${systemInfo?.model || 'FD1204S-B0'}`
                    : inspectedData.kind === 'pon'
                    ? `${inspectedData.ponNode.ponLabel} (${inspectedData.ponNode.slotPort})`
                    : inspectedData.kind === 'splitter'
                    ? `${inspectedData.tgNode.tgBox} · ${inspectedData.branchNode.ratio}`
                    : inspectedData.lineNode.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelection(null)}
                aria-label="Close Inspector"
                className="p-1.5 rounded-lg text-[#9E97C8] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectedData.kind === 'olt' && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10.5px] font-sans text-[#9E97C8]">CPU / Memory</div>
                    <div className="text-sm font-semibold text-white mt-0.5">
                      {systemInfo?.cpuPercent ?? 0}% · {systemInfo?.memoryPercent ?? 0}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-2.5">
                    <div className="text-[10.5px] font-sans text-[#9E97C8]">Chassis Temp</div>
                    <div className="text-sm font-semibold text-cyan-300 mt-0.5">
                      {(systemInfo?.temperatureC ?? 44).toFixed(1)}°C
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-[#C4BEE8] mb-2">
                    Current OLT Ports ({ports.length})
                  </div>
                  <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
                    {ports.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-white truncate">
                            {p.label} · {p.slotPort}
                          </div>
                          <div className="text-[10.5px] text-[#9E97C8] truncate">
                            {p.description}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div
                            className={`text-[11px] font-semibold ${
                              p.status === 'Up' ? 'text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            {p.status} · {p.speed}
                          </div>
                          <div className="text-[10px] text-cyan-300">
                            {p.rxMbps.toFixed(1)}↓ / {p.txMbps.toFixed(1)}↑ Mbps
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {inspectedData.kind === 'pon' && (
              <div className="space-y-3 text-xs">
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#221B50] font-mono tabular-nums">
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Status & Speed</span>
                    <span className="text-emerald-300 font-semibold">
                      {inspectedData.ponNode.status} · {inspectedData.portObj?.speed || '1.25G'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">SFP TX / RX Power</span>
                    <span className="text-cyan-300">
                      {inspectedData.ponNode.txPowerDbm !== null
                        ? `${inspectedData.ponNode.txPowerDbm.toFixed(2)} dBm`
                        : 'N/A'}{' '}
                      /{' '}
                      {inspectedData.ponNode.rxPowerDbm !== null
                        ? `${inspectedData.ponNode.rxPowerDbm.toFixed(2)} dBm`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">SFP Temp / Bias</span>
                    <span className="text-white">
                      {inspectedData.portObj?.temperatureC !== null &&
                      inspectedData.portObj?.temperatureC !== undefined
                        ? `${inspectedData.portObj.temperatureC.toFixed(1)}°C`
                        : 'N/A'}{' '}
                      ·{' '}
                      {inspectedData.portObj?.biasMa !== null &&
                      inspectedData.portObj?.biasMa !== undefined
                        ? `${inspectedData.portObj.biasMa.toFixed(1)} mA`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Max Fiber Span</span>
                    <span className="text-white">{inspectedData.ponNode.maxCableMeter} m</span>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-[#C4BEE8] mb-2">
                    Splitters on {inspectedData.ponNode.ponLabel}
                  </div>
                  <div className="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                    {inspectedData.ponNode.tgs.flatMap((tg) =>
                      tg.branches.map((br) => (
                        <button
                          key={br.id}
                          type="button"
                          onClick={() =>
                            setSelection({
                              kind: 'splitter',
                              ponPortId: inspectedData.ponNode.ponPort,
                              tgId: tg.id,
                              branchId: br.id,
                            })
                          }
                          className="w-full rounded-lg bg-[#110C2E] border border-[#28205C] hover:border-cyan-400 px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">
                              Splitter {br.ratio} · {tg.tgBox}
                            </div>
                            <div className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums">
                              Out {br.outputDbm.toFixed(1)} dBm · {br.lines.length}/{br.capacity} Ports
                            </div>
                          </div>
                          <span className="text-[11px] font-mono text-emerald-300 shrink-0 tabular-nums">
                            {br.onlineCount} OK
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {inspectedData.kind === 'splitter' && (
              <div className="space-y-3 text-xs">
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#221B50] font-mono tabular-nums">
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Upstream PON</span>
                    <span className="text-cyan-300 font-semibold">
                      {inspectedData.ponNode.ponLabel} ({inspectedData.ponNode.slotPort})
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Optical Budget</span>
                    <span className="text-white">
                      In {inspectedData.branchNode.inputDbm} → Out{' '}
                      {inspectedData.branchNode.outputDbm} dBm (-{inspectedData.branchNode.lossDb} dB)
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Port Utilization</span>
                    <span className="text-emerald-300">
                      {inspectedData.branchNode.lines.length} Used /{' '}
                      {Math.max(
                        0,
                        inspectedData.branchNode.capacity - inspectedData.branchNode.lines.length
                      )}{' '}
                      Free
                    </span>
                  </div>
                </div>

                {onInspectSplitter && (
                  <button
                    type="button"
                    onClick={() => onInspectSplitter(inspectedData.branchNode.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open Full Splitter Core Map</span>
                  </button>
                )}

                <div>
                  <div className="text-[11px] font-semibold text-[#C4BEE8] mb-2">
                    Connected ONUs ({inspectedData.branchNode.lines.length})
                  </div>
                  <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                    {inspectedData.branchNode.lines.map((ln) => (
                      <button
                        key={ln.onu.id}
                        type="button"
                        onClick={() =>
                          setSelection({
                            kind: 'onu',
                            ponPortId: inspectedData.ponNode.ponPort,
                            tgId: inspectedData.tgNode.id,
                            branchId: inspectedData.branchNode.id,
                            onuId: ln.onu.id,
                          })
                        }
                        className="w-full rounded-lg bg-[#110C2E] border border-[#28205C] hover:border-cyan-400 px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{ln.name}</div>
                          <div className="text-[10.5px] font-mono text-[#9E97C8] truncate">
                            {ln.memberId} · {ln.meter} m
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-mono font-semibold shrink-0 tabular-nums ${
                            ln.status === 'Online' ? 'text-emerald-300' : 'text-rose-400'
                          }`}
                        >
                          {ln.rxPowerDbm !== null ? `${ln.rxPowerDbm.toFixed(2)} dBm` : ln.status}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {inspectedData.kind === 'onu' && (
              <div className="space-y-3 text-xs">
                {/* Optical Hop Path Chain */}
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3 space-y-2">
                  <div className="text-[11px] font-semibold text-cyan-300 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Optical Signal Path</span>
                  </div>
                  <div className="text-[11px] text-[#DCD7F7] leading-relaxed font-mono">
                    {inspectedData.ponNode.ponLabel} ({inspectedData.ponNode.slotPort}) →{' '}
                    {inspectedData.tgNode.tgBox} → Splitter {inspectedData.branchNode.ratio} → Drop
                    Core #{inspectedData.trace.dropCoreNumber} (
                    {inspectedData.trace.dropCoreColor.nameBn}) → ONU
                  </div>
                </div>

                {/* Live Telemetry Metrics */}
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] divide-y divide-[#221B50] font-mono tabular-nums">
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Status</span>
                    <span
                      className={
                        inspectedData.lineNode.status === 'Online'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                      }
                    >
                      {inspectedData.lineNode.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">ONU RX / TX</span>
                    <span className="text-cyan-300">
                      {inspectedData.lineNode.rxPowerDbm !== null
                        ? `${inspectedData.lineNode.rxPowerDbm.toFixed(2)} dBm`
                        : 'LOS'}{' '}
                      /{' '}
                      {inspectedData.lineNode.txPowerDbm !== null
                        ? `${inspectedData.lineNode.txPowerDbm.toFixed(2)} dBm`
                        : '--'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Distance & MAC</span>
                    <span className="text-white">
                      {inspectedData.lineNode.meter} m · {inspectedData.lineNode.mac}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Area / Address</span>
                    <span className="font-sans text-white truncate max-w-[175px]">
                      {inspectedData.trace.address}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="font-sans text-[#9E97C8]">Live Rate</span>
                    <span className="text-emerald-300">
                      {inspectedData.lineNode.downloadMbps.toFixed(1)}↓ /{' '}
                      {inspectedData.lineNode.uploadMbps.toFixed(1)}↑ Mbps
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {onInspectLine && (
                    <button
                      type="button"
                      onClick={() => onInspectLine(inspectedData.lineNode.onu)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Cable className="w-3.5 h-3.5" />
                      <span>Inspect Line / TJ</span>
                    </button>
                  )}
                  {onOpenAuditForOnu && (
                    <button
                      type="button"
                      onClick={() => onOpenAuditForOnu(inspectedData.lineNode.onu.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#3B3186] text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Wrench className="w-3.5 h-3.5 text-amber-300" />
                      <span>Fiber Audit</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
