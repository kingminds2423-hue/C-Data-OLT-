import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  CheckCircle2,
  Edit3,
  Eye,
  Gauge,
  Layers,
  Maximize2,
  Network,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Ruler,
  Save,
  Search,
  Stethoscope,
  Thermometer,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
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
import {
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonBandwidthSample,
  PonThresholdConfig,
} from '../types/olt';
import { analyzeLineOpticalPath, LineOpticalAnalysis } from '../utils/opticalPath';
import { evaluatePonPort, getEffectivePonThreshold } from '../utils/ponThresholds';
import { computePortRoadAndReceiveMetrics } from '../utils/ponSfpRoadTelemetry';
import {
  getBrowserNotificationPermission,
  loadSfpPushConfig,
  requestBrowserNotificationPermission,
  saveSfpPushConfig,
  sendBrowserPushNotification,
  SfpPushNotificationConfig,
} from '../utils/sfpNotifications';
import {
  analyzeUplinkPort,
  buildDefaultUplinkTgHops,
  isUplinkPort,
  loadUplinkConfigs,
  saveUplinkConfig,
  UplinkCustomConfig,
  UplinkProbeState,
  UplinkTelemetrySummary,
  UplinkTgHopConfig,
} from '../utils/uplinkTelemetry';
import { SfpPortLiveTelemetryGraph } from './SfpPortLiveTelemetryGraph';
import { OpticalPowerMeter } from './OpticalPowerMeter';
import { SfpStreamingChart } from './SfpStreamingChart';
import { SfpDigitalDisplayBoard } from './SfpDigitalDisplayBoard';
import { RxPowerSparkline, RxSparklinePoint } from './RxPowerSparkline';
import { SfpInventoryModal } from './SfpInventoryModal';
import { SfpDiagnosticsModal } from './SfpDiagnosticsModal';
import { PortAliasBar } from './PortAliasBar';

interface SfpTelemetryDashboardViewProps {
  systemInfo?: OltSystemInfo | null;
  ports: OltPort[];
  onus: OnuDevice[];
  ponHistory: PonBandwidthSample[];
  thresholds: PonThresholdConfig;
  livePolling: boolean;
  isDemoMode?: boolean;
  oltPortalUrl?: string;
  onToggleLivePolling: () => void;
  onUpdatePort?: (portId: string, patch: Partial<OltPort>) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFiberAudit?: (onuId: string) => void;
  onOpenPortInsights?: (portId?: string) => void;
  onOpenOpticalHealthDiagnostic?: (portId: string) => void;
  onNotify?: (msg: string) => void;
  readOnly?: boolean;
}

interface LiveSfpStreamPoint {
  time: string;
  totalMbps: number;
  downloadMbps: number;
  uploadMbps: number;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  worstOnuRxDbm: number | null;
  avgTjLossDb: number;
  avgPingMs: number | null;
  packetLossPct: number;
}

type GraphMode = 'bandwidth' | 'power' | 'ping_los' | 'tg_los';

function parseRatedSpeedMbps(speedStr: string): number {
  const s = (speedStr || '').toUpperCase();
  if (s.includes('10G')) return 10000;
  if (s.includes('2.5G')) return 2500;
  if (s.includes('1.25G')) return 1250;
  const num = parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 1000;
  return s.includes('G') ? num * 1000 : num;
}

function formatTimeLabel(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
    d.getSeconds()
  ).padStart(2, '0')}`;
}

export const SfpTelemetryDashboardView: React.FC<SfpTelemetryDashboardViewProps> = ({
  systemInfo = null,
  ports,
  onus,
  ponHistory,
  thresholds,
  livePolling,
  isDemoMode = false,
  oltPortalUrl,
  onToggleLivePolling,
  onUpdatePort,
  onInspectLine,
  onOpenFiberAudit,
  onOpenPortInsights,
  onOpenOpticalHealthDiagnostic,
  onNotify,
  readOnly = false,
}) => {
  const fiberSfpPorts = useMemo(
    () =>
      ports.filter(
        (p) =>
          p.media === 'Fiber' ||
          p.group === 'PON' ||
          p.group === 'GE_SFP' ||
          p.group === 'XGE'
      ),
    [ports]
  );

  const allUplinkPorts = useMemo(() => ports.filter((p) => isUplinkPort(p)), [ports]);

  const [selectedPortId, setSelectedPortId] = useState<string>('ALL');
  const [groupByRole, setGroupByRole] = useState<boolean>(true);
  const [showUplinkRole, setShowUplinkRole] = useState<boolean>(true);
  const [showAccessRole, setShowAccessRole] = useState<boolean>(true);
  const [pushConfig, setPushConfig] = useState<SfpPushNotificationConfig>(() => loadSfpPushConfig());
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const lastPushedAtRef = useRef<Record<string, number>>({});
  const [expandedPortId, setExpandedPortId] = useState<string | null>(null);
  const [diagnosticsPortId, setDiagnosticsPortId] = useState<string | null>(null);
  const [graphMode, setGraphMode] = useState<GraphMode>('bandwidth');
  const [streamPaused, setStreamPaused] = useState<boolean>(false);
  const [autoSystemEnabled, setAutoSystemEnabled] = useState<boolean>(true);
  const [autoScanIndex, setAutoScanIndex] = useState<number>(0);
  const [selectedOnuId, setSelectedOnuId] = useState<string>('');
  const [onuFilter, setOnuFilter] = useState<string>('');
  const [streamBuffer, setStreamBuffer] = useState<LiveSfpStreamPoint[]>([]);

  useEffect(() => {
    saveSfpPushConfig(pushConfig);
  }, [pushConfig]);

  const handleTogglePushEnabled = useCallback(
    async (nextEnabled: boolean) => {
      setPushConfig((prev) => ({ ...prev, enabled: nextEnabled }));
      if (nextEnabled) {
        const perm = await requestBrowserNotificationPermission();
        setNotifPermission(perm);
        onNotify?.(
          perm === 'granted'
            ? 'SFP automated push notifications enabled.'
            : 'SFP automated alert notifications enabled (in-app toast active).'
        );
      } else {
        onNotify?.('SFP automated push notifications disabled.');
      }
    },
    [onNotify]
  );

  const handleRequestPushPermission = useCallback(async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      sendBrowserPushNotification(
        'SFP Push Alerts Ready',
        'Browser push notifications authorized for high-temperature and low-power events.',
        'sfp-push-auth-ready'
      );
      onNotify?.('Browser push notification permission granted.');
    } else if (perm === 'denied') {
      onNotify?.('Browser push blocked; in-app alert banners will be used.');
    }
  }, [onNotify]);

  const roleCounts = useMemo(() => {
    const uplink = fiberSfpPorts.filter((p) => isUplinkPort(p));
    const access = fiberSfpPorts.filter((p) => !isUplinkPort(p));
    return {
      uplinkTotal: uplink.length,
      uplinkUp: uplink.filter((p) => p.status === 'Up').length,
      accessTotal: access.length,
      accessUp: access.filter((p) => p.status === 'Up').length,
    };
  }, [fiberSfpPorts]);

  useEffect(() => {
    if (selectedPortId === 'ALL') return;
    const selectedPort = ports.find((p) => p.id === selectedPortId);
    if (!selectedPort) return;
    const isUplink = isUplinkPort(selectedPort);
    if ((isUplink && !showUplinkRole) || (!isUplink && !showAccessRole)) {
      setSelectedPortId('ALL');
    }
  }, [selectedPortId, ports, showUplinkRole, showAccessRole]);

  // Uplink live Ping Probe + editable Length & TG-to-TG config
  const [uplinkProbe, setUplinkProbe] = useState<UplinkProbeState | null>(null);
  const [pingChecking, setPingChecking] = useState<boolean>(false);
  const [showCopperUplinks, setShowCopperUplinks] = useState<boolean>(false);
  const [uplinkConfigs, setUplinkConfigs] = useState<Record<string, UplinkCustomConfig>>(() =>
    loadUplinkConfigs()
  );
  const [editingUplinkId, setEditingUplinkId] = useState<string | null>(null);
  const [draftPeerName, setDraftPeerName] = useState<string>('');
  const [draftTargetIp, setDraftTargetIp] = useState<string>('');
  const [draftLengthM, setDraftLengthM] = useState<string>('');
  const [draftTgHops, setDraftTgHops] = useState<UplinkTgHopConfig[]>([]);

  const handleSavePortAlias = useCallback(
    (portId: string, alias: string) => {
      const cleaned = alias.trim();
      onUpdatePort?.(portId, { alias: cleaned || undefined });
    },
    [onUpdatePort]
  );

  useEffect(() => {
    const syncConfigs = () => setUplinkConfigs(loadUplinkConfigs());
    window.addEventListener('olt-uplink-config-updated', syncConfigs);
    window.addEventListener('storage', syncConfigs);
    return () => {
      window.removeEventListener('olt-uplink-config-updated', syncConfigs);
      window.removeEventListener('storage', syncConfigs);
    };
  }, []);

  const runUplinkPingProbe = useCallback(async () => {
    setPingChecking(true);
    try {
      const params = new URLSearchParams();
      if ((oltPortalUrl || '').trim()) {
        params.set('url', (oltPortalUrl || '').trim());
      }
      const resp = await fetch(`/api/olt/uplink-insights?${params.toString()}`);
      const data = await resp.json();
      const ping = data?.pingDiagnostics;
      if (resp.ok && ping) {
        setUplinkProbe({
          reachable: Boolean(ping.reachable),
          latencyMs: typeof ping.avgMs === 'number' ? ping.avgMs : null,
          minMs: typeof ping.minMs === 'number' ? ping.minMs : null,
          maxMs: typeof ping.maxMs === 'number' ? ping.maxMs : null,
          jitterMs: typeof ping.jitterMs === 'number' ? ping.jitterMs : null,
          packetLossPct:
            typeof ping.packetLossPct === 'number' ? ping.packetLossPct : undefined,
          checkedAt: new Date().toLocaleTimeString(),
          error: ping.reachable ? undefined : ping.probeNote,
        });
      } else {
        setUplinkProbe({
          reachable: false,
          latencyMs: null,
          checkedAt: new Date().toLocaleTimeString(),
          error: 'Probe unavailable',
        });
      }
    } catch {
      setUplinkProbe({
        reachable: false,
        latencyMs: null,
        checkedAt: new Date().toLocaleTimeString(),
        error: 'Probe unavailable',
      });
    } finally {
      setPingChecking(false);
    }
  }, [oltPortalUrl]);

  useEffect(() => {
    runUplinkPingProbe();
  }, [runUplinkPingProbe]);

  const uplinkSummaries = useMemo<UplinkTelemetrySummary[]>(() => {
    return allUplinkPorts.map((port) =>
      analyzeUplinkPort(port, uplinkProbe, uplinkConfigs[port.id])
    );
  }, [allUplinkPorts, uplinkProbe, uplinkConfigs]);

  const uplinkById = useMemo(() => {
    const map = new Map<string, UplinkTelemetrySummary>();
    for (const u of uplinkSummaries) map.set(u.port.id, u);
    return map;
  }, [uplinkSummaries]);

  const openUplinkEditor = (summary: UplinkTelemetrySummary) => {
    const cfg = uplinkConfigs[summary.port.id];
    setEditingUplinkId(summary.port.id);
    setDraftPeerName(cfg?.peerName ?? summary.peerName);
    setDraftTargetIp(cfg?.targetIp ?? summary.targetIp);
    setDraftLengthM(String(summary.lengthMeters));
    setDraftTgHops(
      cfg?.tgHops && cfg.tgHops.length > 0
        ? cfg.tgHops.map((h) => ({ ...h }))
        : summary.lengthMeters > 0
        ? buildDefaultUplinkTgHops(summary.port, summary.lengthMeters, summary.peerName)
        : []
    );
  };

  const handleSaveUplinkEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUplinkId) return;
    const parsedLength = Math.max(0, Math.round(Number(draftLengthM) || 0));
    const cleanHops = draftTgHops
      .filter((h) => h.label.trim().length > 0)
      .map((h, idx) => ({
        ...h,
        id: h.id || `${editingUplinkId}-tg-${idx + 1}`,
        label: h.label.trim(),
        location: h.location.trim() || h.label.trim(),
        distanceMeters: Math.max(1, Math.round(Number(h.distanceMeters) || parsedLength || 10)),
        spliceLossDb: Math.max(0.05, Number(h.spliceLossDb) || 0.35),
      }));

    const nextConfigs = saveUplinkConfig(editingUplinkId, {
      peerName: draftPeerName.trim() || undefined,
      targetIp: draftTargetIp.trim() || undefined,
      cableLengthMeters: parsedLength > 0 ? parsedLength : undefined,
      tgHops: parsedLength > 0 && cleanHops.length > 0 ? cleanHops : undefined,
    });
    setUplinkConfigs(nextConfigs);

    if (onUpdatePort) {
      onUpdatePort(editingUplinkId, {
        measuredCableLengthMeters: parsedLength > 0 ? parsedLength : null,
        description: draftPeerName.trim() || undefined,
      });
    }
    setEditingUplinkId(null);
  };

  // Per-SFP computed metrics including Total/Down/Up BW, Power, Length, and TG-to-TG LOS
  const sfpSummaries = useMemo(() => {
    return fiberSfpPorts.map((port) => {
      const portOnus = onus.filter((o) => o.ponPortId === port.id);
      const isPon = port.group === 'PON';
      const uplinkAnalysis = !isPon ? uplinkById.get(port.id) || null : null;
      const activeOnus = portOnus.filter((o) => o.status === 'Online' && o.active);
      const losOnus = portOnus.filter(
        (o) => o.status === 'LOS' || o.status === 'Offline' || o.status === 'Dying Gasp'
      );

      const evalPon = isPon ? evaluatePonPort(port, portOnus, thresholds) : null;
      const downloadMbps = uplinkAnalysis
        ? uplinkAnalysis.downloadMbps
        : port.status === 'Up'
        ? evalPon
          ? evalPon.downMbps
          : Number((port.txMbps > 0 ? port.txMbps : 0).toFixed(1))
        : 0;
      const uploadMbps = uplinkAnalysis
        ? uplinkAnalysis.uploadMbps
        : port.status === 'Up'
        ? evalPon
          ? evalPon.upMbps
          : Number((port.rxMbps > 0 ? port.rxMbps : 0).toFixed(1))
        : 0;
      const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
      const ratedMbps = parseRatedSpeedMbps(port.speed);
      const utilizationPct = Math.min(100, Number(((totalMbps / ratedMbps) * 100).toFixed(1)));

      const distancesMeters = portOnus
        .map((o) => Math.max(0, Math.round((o.distanceKm || 0) * 1000)))
        .filter((m) => m > 0);
      const maxLengthM = uplinkAnalysis
        ? uplinkAnalysis.lengthMeters
        : distancesMeters.length > 0
        ? Math.max(...distancesMeters)
        : port.measuredCableLengthMeters ?? 0;
      const avgLengthM = uplinkAnalysis
        ? uplinkAnalysis.lengthMeters
        : distancesMeters.length > 0
        ? Math.round(distancesMeters.reduce((a, b) => a + b, 0) / distancesMeters.length)
        : port.measuredCableLengthMeters ?? 0;
      const minLengthM = uplinkAnalysis
        ? uplinkAnalysis.lengthMeters
        : distancesMeters.length > 0
        ? Math.min(...distancesMeters)
        : port.measuredCableLengthMeters ?? 0;

      const rxValues = portOnus
        .map((o) => o.rxPowerDbm)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const avgOnuRxDbm =
        rxValues.length > 0
          ? Number((rxValues.reduce((s, v) => s + v, 0) / rxValues.length).toFixed(2))
          : uplinkAnalysis?.rxPowerDbm ?? null;
      const worstOnuRxDbm =
        rxValues.length > 0 ? Math.min(...rxValues) : uplinkAnalysis?.rxPowerDbm ?? null;

      // Analyze TG-to-TG spans across all ONUs attached to this SFP (or Uplink trunk spans)
      let totalTjHops = 0;
      let totalTjLossDb = 0;
      let maxSingleTjLossDb = 0;
      let faultSpanCount = 0;
      let worstSpanLabel = 'Nominal';

      const onuAnalyses = portOnus.map((onu) => {
        const analysis = analyzeLineOpticalPath(onu, port);
        for (let idx = 0; idx < analysis.tjBoxes.length; idx++) {
          const tj = analysis.tjBoxes[idx];
          totalTjHops++;
          totalTjLossDb += tj.lossDb;
          if (tj.lossDb > maxSingleTjLossDb) {
            maxSingleTjLossDb = tj.lossDb;
            const prevLabel = idx === 0 ? 'OLT SFP' : `TG${idx}`;
            worstSpanLabel = `${prevLabel} → TG${idx + 1} (${tj.distanceMeters}m)`;
          }
          if (tj.status === 'High Loss' || tj.status === 'Cut / LOS') {
            faultSpanCount++;
          }
        }
        return { onu, analysis };
      });

      if (uplinkAnalysis) {
        totalTjHops = uplinkAnalysis.tgBoxes.length;
        totalTjLossDb = uplinkAnalysis.totalTgLossDb;
        maxSingleTjLossDb = uplinkAnalysis.maxSingleTgLossDb;
        faultSpanCount = uplinkAnalysis.faultSpanCount;
        worstSpanLabel = uplinkAnalysis.worstSpanLabel;
      }

      const avgTjLossDb = uplinkAnalysis
        ? uplinkAnalysis.avgTgLossDb
        : totalTjHops > 0
        ? Number((totalTjLossDb / totalTjHops).toFixed(2))
        : 0;

      // Ping & Packet Loss telemetry across attached ONUs (or uplink RTT baseline / live probe)
      const pingValues = onuAnalyses
        .map((a) => a.analysis.pingLatencyMs)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const avgPingMs = uplinkAnalysis
        ? uplinkAnalysis.pingMs
        : pingValues.length > 0
        ? Number((pingValues.reduce((s, v) => s + v, 0) / pingValues.length).toFixed(1))
        : null;
      const maxPingMs = uplinkAnalysis
        ? uplinkAnalysis.pingMs
        : pingValues.length > 0
        ? Number(Math.max(...pingValues).toFixed(1))
        : avgPingMs;
      const timeoutOnuCount = uplinkAnalysis
        ? uplinkAnalysis.isUp
          ? 0
          : 1
        : onuAnalyses.filter((a) => a.analysis.pingLatencyMs === null).length;
      const avgPacketLossPct = uplinkAnalysis
        ? uplinkAnalysis.packetLossPct
        : portOnus.length > 0
        ? Number(
            (
              portOnus.reduce((s, o) => s + (o.packetLossPct || 0), 0) / portOnus.length
            ).toFixed(2)
          )
        : 0;
      const weakRxOnuCount = uplinkAnalysis
        ? uplinkAnalysis.rxPowerDbm !== null && uplinkAnalysis.rxPowerDbm < -24
          ? 1
          : 0
        : rxValues.filter((v) => v < -27).length;

      const roadMetrics = computePortRoadAndReceiveMetrics(
        port,
        portOnus,
        uplinkAnalysis,
        uplinkProbe?.latencyMs ?? null
      );

      return {
        port,
        portOnus,
        uplinkAnalysis,
        roadMetrics,
        trunkLengthM: roadMetrics.trunkLengthM,
        activeCount: uplinkAnalysis ? (uplinkAnalysis.isUp ? 1 : 0) : activeOnus.length,
        losCount: uplinkAnalysis
          ? uplinkAnalysis.faultSpanCount
          : losOnus.length,
        weakRxOnuCount,
        downloadMbps,
        uploadMbps,
        totalMbps,
        ratedMbps,
        utilizationPct,
        maxLengthM,
        avgLengthM,
        minLengthM,
        avgOnuRxDbm,
        worstOnuRxDbm,
        totalTjHops,
        avgTjLossDb,
        maxSingleTjLossDb: Number(maxSingleTjLossDb.toFixed(2)),
        faultSpanCount,
        worstSpanLabel,
        avgPingMs: uplinkAnalysis ? uplinkAnalysis.pingMs : avgPingMs ?? roadMetrics.pingMs,
        maxPingMs,
        timeoutOnuCount,
        avgPacketLossPct,
        onuAnalyses,
        hasIssue: Boolean(
          evalPon?.hasSfpIssue ||
            faultSpanCount > 0 ||
            losOnus.length > 0 ||
            timeoutOnuCount > 0 ||
            (uplinkAnalysis ? uplinkAnalysis.overallHealth === 'Warning' || uplinkAnalysis.overallHealth === 'Critical' : port.status !== 'Up')
        ),
      };
    });
  }, [fiberSfpPorts, onus, thresholds, uplinkById, uplinkProbe?.latencyMs]);

  const activeSummary = useMemo(() => {
    if (selectedPortId !== 'ALL') {
      const found = sfpSummaries.find((s) => s.port.id === selectedPortId);
      if (found) return found;
    }

    // Aggregate across fiber SFPs without double-counting PON + Uplink customer traffic
    const upPorts = sfpSummaries.filter((s) => s.port.status === 'Up');
    const ponSummaries = sfpSummaries.filter((s) => s.port.group === 'PON');
    const bwSourceSummaries = ponSummaries.length > 0 ? ponSummaries : sfpSummaries;

    const downloadMbps = Number(
      bwSourceSummaries.reduce((sum, s) => sum + s.downloadMbps, 0).toFixed(1)
    );
    const uploadMbps = Number(
      bwSourceSummaries.reduce((sum, s) => sum + s.uploadMbps, 0).toFixed(1)
    );
    const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
    const ratedMbps = Math.max(
      1000,
      bwSourceSummaries.reduce((sum, s) => sum + s.ratedMbps, 0)
    );
    const utilizationPct = Math.min(100, Number(((totalMbps / ratedMbps) * 100).toFixed(1)));

    const tempList = upPorts
      .map((s) => s.port.temperatureC)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const biasList = upPorts
      .map((s) => s.port.biasMa)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    // Compute representative PON launch Tx / Road Exit & SFP Rx across active ports (never leave blank in ALL mode)
    const txSourcePorts = (ponSummaries.some(
      (s) => s.port.status === 'Up' && (s.port.txPowerDbm !== null || s.roadMetrics.sfpTxDbm !== null)
    )
      ? ponSummaries
      : upPorts
    )
      .map((s) => s.port.txPowerDbm ?? s.roadMetrics.sfpTxDbm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const rxSourcePorts = upPorts
      .map((s) => s.port.rxPowerDbm ?? s.roadMetrics.oltRxDbm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const roadExitList = (ponSummaries.some((s) => s.roadMetrics.roadExitDbm !== null)
      ? ponSummaries
      : upPorts
    )
      .map((s) => s.roadMetrics.roadExitDbm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const roadFirstTjList = upPorts
      .map((s) => s.roadMetrics.roadFirstTjDbm)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const avgTx =
      txSourcePorts.length > 0
        ? Number((txSourcePorts.reduce((a, b) => a + b, 0) / txSourcePorts.length).toFixed(2))
        : null;
    const avgRx =
      rxSourcePorts.length > 0
        ? Number((rxSourcePorts.reduce((a, b) => a + b, 0) / rxSourcePorts.length).toFixed(2))
        : null;
    const avgRoadExit =
      roadExitList.length > 0
        ? Number((roadExitList.reduce((a, b) => a + b, 0) / roadExitList.length).toFixed(2))
        : null;
    const avgRoadFirstTj =
      roadFirstTjList.length > 0
        ? Number((roadFirstTjList.reduce((a, b) => a + b, 0) / roadFirstTjList.length).toFixed(2))
        : null;

    const avgTemp =
      tempList.length > 0
        ? Number((tempList.reduce((a, b) => a + b, 0) / tempList.length).toFixed(1))
        : null;
    const avgBias =
      biasList.length > 0
        ? Number((biasList.reduce((a, b) => a + b, 0) / biasList.length).toFixed(1))
        : null;

    const allOnusLengths = onus
      .map((o) => Math.max(0, Math.round((o.distanceKm || 0) * 1000)))
      .filter((m) => m > 0);
    const trunkLengths = upPorts
      .map((s) => s.trunkLengthM)
      .filter((m) => m > 0);
    const maxTrunkLengthM = trunkLengths.length > 0 ? Math.max(...trunkLengths) : 0;
    const maxLengthM = Math.max(
      allOnusLengths.length > 0 ? Math.max(...allOnusLengths) : 0,
      maxTrunkLengthM
    );
    const avgLengthM =
      allOnusLengths.length > 0
        ? Math.round(allOnusLengths.reduce((a, b) => a + b, 0) / allOnusLengths.length)
        : maxTrunkLengthM;
    const minLengthM = allOnusLengths.length > 0 ? Math.min(...allOnusLengths) : maxTrunkLengthM;

    const onuRxAll = onus
      .map((o) => o.rxPowerDbm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgOnuRxDbm =
      onuRxAll.length > 0
        ? Number((onuRxAll.reduce((a, b) => a + b, 0) / onuRxAll.length).toFixed(2))
        : null;
    const worstOnuRxDbm = onuRxAll.length > 0 ? Math.min(...onuRxAll) : null;

    const allAnalyses = sfpSummaries.flatMap((s) => s.onuAnalyses);
    const totalTjHops = sfpSummaries.reduce((sum, s) => sum + s.totalTjHops, 0);
    const faultSpanCount = sfpSummaries.reduce((sum, s) => sum + s.faultSpanCount, 0);
    let maxSingleTjLossDb = 0;
    let worstSpanLabel = 'Nominal';
    let avgLossSum = 0;
    let avgLossCount = 0;
    for (const s of sfpSummaries) {
      if (s.totalTjHops > 0) {
        avgLossSum += s.avgTjLossDb * s.totalTjHops;
        avgLossCount += s.totalTjHops;
      }
      if (s.maxSingleTjLossDb > maxSingleTjLossDb) {
        maxSingleTjLossDb = s.maxSingleTjLossDb;
        worstSpanLabel = `${s.port.id} · ${s.worstSpanLabel}`;
      }
    }

    const pingList = sfpSummaries
      .map((s) => s.avgPingMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const maxPingList = sfpSummaries
      .map((s) => s.maxPingMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgPingMs =
      pingList.length > 0
        ? Number((pingList.reduce((a, b) => a + b, 0) / pingList.length).toFixed(1))
        : null;
    const maxPingMs =
      maxPingList.length > 0 ? Number(Math.max(...maxPingList).toFixed(1)) : null;
    const timeoutOnuCount = sfpSummaries.reduce((sum, s) => sum + s.timeoutOnuCount, 0);
    const weakRxOnuCount = sfpSummaries.reduce((sum, s) => sum + s.weakRxOnuCount, 0);
    const avgPacketLossPct =
      sfpSummaries.length > 0
        ? Number(
            (
              sfpSummaries.reduce((sum, s) => sum + s.avgPacketLossPct, 0) /
              sfpSummaries.length
            ).toFixed(2)
          )
        : 0;

    const aggRoadBudgetLoss =
      avgRoadExit !== null && avgOnuRxDbm !== null
        ? Number(Math.max(0, avgRoadExit - avgOnuRxDbm).toFixed(2))
        : avgRoadExit !== null && avgRx !== null
        ? Number(Math.max(0, avgRoadExit - avgRx).toFixed(2))
        : null;

    return {
      port: {
        id: 'ALL',
        label: `All SFPs (${upPorts.length}/${sfpSummaries.length} Up)`,
        slotPort: 'SFP Matrix',
        group: 'PON' as const,
        media: 'Fiber' as const,
        status: upPorts.length > 0 ? ('Up' as const) : ('Down' as const),
        adminEnabled: true,
        speed: `${(ratedMbps / 1000).toFixed(1)}G Agg`,
        duplex: 'Full' as const,
        pvid: 1,
        description: 'Combined Fiber SFP Transceivers',
        txPowerDbm: avgTx,
        rxPowerDbm: avgRx,
        temperatureC: avgTemp,
        voltageV: 3.3,
        biasMa: avgBias,
        rxMbps: 0,
        txMbps: 0,
        packetsRx: 0,
        packetsTx: 0,
        crcErrors: sfpSummaries.reduce((a, s) => a + s.port.crcErrors, 0),
        dropErrors: sfpSummaries.reduce((a, s) => a + s.port.dropErrors, 0),
      },
      portOnus: onus,
      uplinkAnalysis: null,
      trunkLengthM: maxTrunkLengthM,
      roadMetrics: {
        portId: 'ALL',
        isPon: true,
        isUplink: false,
        isFiber: true,
        isUp: upPorts.length > 0,
        sfpTxDbm: avgTx,
        sfpTxMw: avgTx !== null ? Number(Math.pow(10, avgTx / 10).toFixed(2)) : null,
        txIsEstimated:
          ponSummaries.some((s) => s.roadMetrics.txIsEstimated) &&
          !ponSummaries.some((s) => s.port.txPowerDbm !== null),
        odfPatchLossDb: 0.5,
        roadExitDbm: avgRoadExit,
        roadExitMw: avgRoadExit !== null ? Number(Math.pow(10, avgRoadExit / 10).toFixed(2)) : null,
        roadFirstTjDbm: avgRoadFirstTj,
        firstTjDistanceM: minLengthM > 0 ? Math.round(minLengthM * 0.65) : 0,
        oltRxDbm: avgRx,
        onuAvgRxDbm: avgOnuRxDbm,
        onuWorstRxDbm: worstOnuRxDbm,
        roadBudgetLossDb: aggRoadBudgetLoss,
        trunkLengthM: maxTrunkLengthM,
        maxOnuM: maxLengthM,
        avgOnuM: avgLengthM,
        minOnuM: minLengthM,
        displayLengthM: maxLengthM,
        pingMs: avgPingMs,
        packetLossPct: avgPacketLossPct,
        downloadMbps,
        uploadMbps,
        totalMbps,
        ratedMbps,
        utilizationPct,
        stageSummaryBn: `সকল সচল SFP গড়: SFP Tx ${
          avgTx !== null ? `${avgTx > 0 ? '+' : ''}${avgTx.toFixed(2)}` : '--'
        } dBm → রোডে বের হয়েছে ${
          avgRoadExit !== null ? `${avgRoadExit > 0 ? '+' : ''}${avgRoadExit.toFixed(2)}` : '--'
        } dBm · OLT রিসিভ ${avgRx !== null ? avgRx.toFixed(2) : '--'} dBm`,
      },
      activeCount: onus.filter((o) => o.status === 'Online' && o.active).length,
      losCount: onus.filter(
        (o) => o.status === 'LOS' || o.status === 'Offline' || o.status === 'Dying Gasp'
      ).length,
      weakRxOnuCount,
      downloadMbps,
      uploadMbps,
      totalMbps,
      ratedMbps,
      utilizationPct,
      maxLengthM,
      avgLengthM,
      minLengthM,
      avgOnuRxDbm,
      worstOnuRxDbm,
      totalTjHops,
      avgTjLossDb: avgLossCount > 0 ? Number((avgLossSum / avgLossCount).toFixed(2)) : 0,
      maxSingleTjLossDb,
      faultSpanCount,
      worstSpanLabel,
      avgPingMs,
      maxPingMs,
      timeoutOnuCount,
      avgPacketLossPct,
      onuAnalyses: allAnalyses,
      hasIssue: sfpSummaries.some((s) => s.hasIssue),
    };
  }, [selectedPortId, sfpSummaries, onus]);

  // Auto-Detected Problem Queue across all SFP ports (TG-to-TG LOS, Cut/LOS, Ping Timeout/Loss)
  const autoProblemQueue = useMemo(() => {
    const items: Array<{
      onu: OnuDevice;
      analysis: LineOpticalAnalysis;
      severity: 'critical' | 'warning';
      issueTitle: string;
      worstTjLossDb: number;
      worstHopLabel: string;
    }> = [];

    for (const { onu, analysis } of activeSummary.onuAnalyses) {
      let worstLoss = 0;
      let worstHopLabel = 'TG1';
      let cutOrHighTj = false;
      analysis.tjBoxes.forEach((tj, idx) => {
        if (tj.lossDb > worstLoss) {
          worstLoss = tj.lossDb;
          worstHopLabel = `${idx === 0 ? 'OLT SFP' : `TG${idx}`} → TG${idx + 1}`;
        }
        if (tj.status === 'Cut / LOS' || tj.status === 'High Loss' || tj.lossDb > 1.5) {
          cutOrHighTj = true;
        }
      });

      const isLos = onu.status === 'LOS' || onu.status === 'Offline' || onu.status === 'Dying Gasp';
      const isPingBad =
        analysis.pingLatencyMs === null || analysis.pingLatencyMs > 18 || onu.packetLossPct > 1;
      const isWeakRx = onu.rxPowerDbm !== null && onu.rxPowerDbm < -27;

      if (isLos || cutOrHighTj || isPingBad || isWeakRx) {
        const reasons: string[] = [];
        if (isLos) reasons.push(`ONU ${onu.status}`);
        if (cutOrHighTj) reasons.push(`TG-TG Loss ${worstLoss.toFixed(2)} dB (${worstHopLabel})`);
        if (isWeakRx && onu.rxPowerDbm !== null) reasons.push(`Rx ${onu.rxPowerDbm.toFixed(1)} dBm`);
        if (analysis.pingLatencyMs === null) reasons.push('Ping Timeout');
        else if (isPingBad) reasons.push(`Ping ${analysis.pingLatencyMs}ms (${onu.packetLossPct}% loss)`);

        items.push({
          onu,
          analysis,
          severity: isLos || analysis.pingLatencyMs === null || worstLoss > 3 ? 'critical' : 'warning',
          issueTitle: reasons.join(' · '),
          worstTjLossDb: Number(worstLoss.toFixed(2)),
          worstHopLabel,
        });
      }
    }

    return items.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
      return b.worstTjLossDb - a.worstTjLossDb;
    });
  }, [activeSummary.onuAnalyses]);

  // Auto System: cycle/focus detected TG-to-TG LOS & Ping problems every 5 seconds when active
  useEffect(() => {
    if (!autoSystemEnabled || autoProblemQueue.length === 0) return;
    const timer = setInterval(() => {
      setAutoScanIndex((prev) => (prev + 1) % autoProblemQueue.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [autoSystemEnabled, autoProblemQueue.length]);


  // Seed & sync live streaming points directly from ponTrafficHistory (3.5s telemetry updates)
  useEffect(() => {
    const ponOnlyPorts = fiberSfpPorts.filter((p) => p.group === 'PON');
    const bwPorts = ponOnlyPorts.length > 0 ? ponOnlyPorts : fiberSfpPorts;

    const seedPoints: LiveSfpStreamPoint[] = ponHistory.slice(-24).map((sample) => {
      let down = 0;
      let up = 0;
      let txPowerDbm: number | null = activeSummary.port.txPowerDbm ?? activeSummary.roadMetrics.sfpTxDbm;
      let rxPowerDbm: number | null = activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm;

      if (selectedPortId === 'ALL') {
        for (const p of bwPorts) {
          const ponPt = sample.perPon[p.id];
          const sfpPt = sample.perSfp?.[p.id];
          if (p.status === 'Up') {
            down += ponPt?.downMbps ?? sfpPt?.downMbps ?? 0;
            up += ponPt?.upMbps ?? sfpPt?.upMbps ?? 0;
          }
        }
        if (down === 0 && up === 0) {
          for (const p of Object.values(sample.perPon)) {
            down += p.downMbps;
            up += p.upMbps;
          }
        }
        txPowerDbm = activeSummary.port.txPowerDbm ?? activeSummary.roadMetrics.sfpTxDbm;
        rxPowerDbm = activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm;
      } else {
        const ponPt = sample.perPon[selectedPortId];
        const sfpPt = sample.perSfp?.[selectedPortId];
        down = ponPt?.downMbps ?? sfpPt?.downMbps ?? activeSummary.downloadMbps;
        up = ponPt?.upMbps ?? sfpPt?.upMbps ?? activeSummary.uploadMbps;
        if (sfpPt?.txPowerDbm !== null && sfpPt?.txPowerDbm !== undefined) {
          txPowerDbm = sfpPt.txPowerDbm;
        }
        if (sfpPt?.rxPowerDbm !== null && sfpPt?.rxPowerDbm !== undefined) {
          rxPowerDbm = sfpPt.rxPowerDbm;
        }
      }

      return {
        time: sample.time,
        totalMbps: Number((down + up).toFixed(1)),
        downloadMbps: Number(down.toFixed(1)),
        uploadMbps: Number(up.toFixed(1)),
        txPowerDbm,
        rxPowerDbm,
        worstOnuRxDbm: activeSummary.worstOnuRxDbm,
        avgTjLossDb: activeSummary.avgTjLossDb,
        avgPingMs: activeSummary.avgPingMs,
        packetLossPct: activeSummary.avgPacketLossPct,
      };
    });

    if (seedPoints.length === 0) {
      seedPoints.push({
        time: formatTimeLabel(new Date()),
        totalMbps: activeSummary.totalMbps,
        downloadMbps: activeSummary.downloadMbps,
        uploadMbps: activeSummary.uploadMbps,
        txPowerDbm: activeSummary.port.txPowerDbm ?? activeSummary.roadMetrics.sfpTxDbm,
        rxPowerDbm: activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm,
        worstOnuRxDbm: activeSummary.worstOnuRxDbm,
        avgTjLossDb: activeSummary.avgTjLossDb,
        avgPingMs: activeSummary.avgPingMs,
        packetLossPct: activeSummary.avgPacketLossPct,
      });
    }
    setStreamBuffer(seedPoints);
  }, [ponHistory, selectedPortId, fiberSfpPorts, activeSummary]);

  // Keep 3.5-second streaming alignment heartbeat when live polling is active & unpaused
  useEffect(() => {
    if (streamPaused || !livePolling) return;
    const id = setInterval(() => {
      setStreamBuffer((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        return [...prev.slice(-28), { ...last, time: formatTimeLabel(new Date()) }];
      });
    }, 3500);
    return () => clearInterval(id);
  }, [streamPaused, livePolling]);

  const latestTick = streamBuffer[streamBuffer.length - 1] || {
    time: formatTimeLabel(new Date()),
    totalMbps: activeSummary.totalMbps,
    downloadMbps: activeSummary.downloadMbps,
    uploadMbps: activeSummary.uploadMbps,
    txPowerDbm: activeSummary.port.txPowerDbm ?? activeSummary.roadMetrics.sfpTxDbm,
    rxPowerDbm: activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm,
    worstOnuRxDbm: activeSummary.worstOnuRxDbm,
    avgTjLossDb: activeSummary.avgTjLossDb,
    avgPingMs: activeSummary.avgPingMs,
    packetLossPct: activeSummary.avgPacketLossPct,
  };

  // Pick candidate ONUs sorted by fault/worst TG-to-TG loss for inspection
  const sortedOnuAnalyses = useMemo(() => {
    const q = onuFilter.trim().toLowerCase();
    const list = [...activeSummary.onuAnalyses].sort((a, b) => {
      const aWorst = Math.max(0, ...a.analysis.tjBoxes.map((t) => t.lossDb));
      const bWorst = Math.max(0, ...b.analysis.tjBoxes.map((t) => t.lossDb));
      const statusScore = (o: OnuDevice) =>
        o.status === 'LOS' ? 3 : o.status === 'Offline' ? 2 : o.hasAlarm ? 1 : 0;
      const diff = statusScore(b.onu) - statusScore(a.onu);
      if (diff !== 0) return diff;
      return bWorst - aWorst;
    });
    if (!q) return list;
    return list.filter(({ onu }) =>
      [onu.name, onu.mac, onu.ponPortId, onu.location]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [activeSummary.onuAnalyses, onuFilter]);

  const inspectedEntry: { onu: OnuDevice; analysis: LineOpticalAnalysis } | null = useMemo(() => {
    if (sortedOnuAnalyses.length === 0) return null;
    if (selectedOnuId) {
      const match = sortedOnuAnalyses.find((item) => item.onu.id === selectedOnuId);
      if (match) return match;
    }
    if (autoSystemEnabled && autoProblemQueue.length > 0 && !onuFilter.trim()) {
      const autoItem = autoProblemQueue[autoScanIndex % autoProblemQueue.length];
      if (autoItem) return { onu: autoItem.onu, analysis: autoItem.analysis };
    }
    return sortedOnuAnalyses[0];
  }, [sortedOnuAnalyses, selectedOnuId, autoSystemEnabled, autoProblemQueue, autoScanIndex, onuFilter]);

  const portDiagnosticChartData = useMemo(() => {
    return sfpSummaries.map((s) => ({
      portId: s.port.id,
      pingMs: s.avgPingMs ?? 0,
      packetLossPct: s.avgPacketLossPct,
      losCount: s.losCount,
      tgMaxLossDb: s.maxSingleTjLossDb,
      faultSpans: s.faultSpanCount,
    }));
  }, [sfpSummaries]);

  const inspectedUplinkSummary = useMemo(() => {
    if (selectedPortId !== 'ALL' && uplinkById.has(selectedPortId)) {
      return uplinkById.get(selectedPortId) || null;
    }
    if (sortedOnuAnalyses.length === 0) {
      return (
        uplinkSummaries.find((u) => u.isUp) ||
        uplinkSummaries.find((u) => u.isFiber) ||
        uplinkSummaries[0] ||
        null
      );
    }
    return null;
  }, [selectedPortId, uplinkById, sortedOnuAnalyses.length, uplinkSummaries]);

  const tgWaterfallData = useMemo(() => {
    if (inspectedEntry) {
      return inspectedEntry.analysis.opticalGraphPoints.map((pt) => ({
        label: pt.label,
        distanceMeters: pt.distanceMeters,
        measuredDbm: pt.powerDbm,
        expectedDbm: pt.expectedDbm,
        hopLossDb: pt.hopLossDb,
        stageType: pt.stageType,
      }));
    }
    if (inspectedUplinkSummary) {
      return inspectedUplinkSummary.opticalGraphPoints.map((pt) => ({
        label: pt.label,
        distanceMeters: pt.distanceMeters,
        measuredDbm: pt.powerDbm,
        expectedDbm: pt.expectedDbm,
        hopLossDb: pt.hopLossDb,
        stageType: pt.stageType,
      }));
    }
    return [];
  }, [inspectedEntry, inspectedUplinkSummary]);

  const formatThroughputDisplay = (mbps: number) => {
    if (mbps >= 1000) {
      return { value: (mbps / 1000).toFixed(2), unit: 'Gbps' };
    }
    return { value: mbps.toFixed(1), unit: 'Mbps' };
  };

  const totalDisp = formatThroughputDisplay(latestTick.totalMbps);
  const downDisp = formatThroughputDisplay(latestTick.downloadMbps);
  const upDisp = formatThroughputDisplay(latestTick.uploadMbps);
  const upSfpCount = sfpSummaries.filter((s) => s.port.status === 'Up').length;
  const peakSfpTemp = useMemo(() => {
    const temps = sfpSummaries
      .map((s) => s.port.temperatureC)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return temps.length > 0 ? Math.max(...temps) : null;
  }, [sfpSummaries]);

  const fallbackRxByPortId = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const s of sfpSummaries) {
      map[s.port.id] = s.port.rxPowerDbm ?? s.roadMetrics.oltRxDbm ?? null;
    }
    return map;
  }, [sfpSummaries]);

  const fallbackTxByPortId = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const s of sfpSummaries) {
      map[s.port.id] = s.port.txPowerDbm ?? s.roadMetrics.sfpTxDbm ?? null;
    }
    return map;
  }, [sfpSummaries]);

  const rx30mSeriesByPortId = useMemo(() => {
    const map: Record<string, RxSparklinePoint[]> = {};
    if (ponHistory.length === 0) return map;
    const latestTs = ponHistory[ponHistory.length - 1]?.timestampMs ?? Date.now();
    const cutoff = latestTs - 30 * 60 * 1000;
    const within30m = ponHistory.filter((pt) => (pt.timestampMs ?? latestTs) >= cutoff);
    const source = within30m.length > 0 ? within30m : ponHistory;
    const maxPts = 48;
    const step = source.length > maxPts ? (source.length - 1) / (maxPts - 1) : 1;
    const sampled: PonBandwidthSample[] =
      source.length <= maxPts
        ? source
        : Array.from({ length: maxPts }, (_, idx) => source[Math.round(idx * step)]);

    for (const p of fiberSfpPorts) {
      const fbRx = fallbackRxByPortId[p.id] ?? null;
      const fbTx = fallbackTxByPortId[p.id] ?? null;
      map[p.id] = sampled.map((sample) => ({
        time: sample.time,
        rxPowerDbm: p.status === 'Up' ? sample.perSfp?.[p.id]?.rxPowerDbm ?? fbRx : null,
        txPowerDbm: p.status === 'Up' ? sample.perSfp?.[p.id]?.txPowerDbm ?? fbTx : null,
      }));
    }
    return map;
  }, [ponHistory, fiberSfpPorts, fallbackRxByPortId, fallbackTxByPortId]);

  // Monitor live SFP telemetry for automated high-temperature & low-power push alerts
  useEffect(() => {
    if (!pushConfig.enabled || (!pushConfig.highTempEnabled && !pushConfig.lowPowerEnabled)) {
      return;
    }
    const now = Date.now();
    const cooldownMs = pushConfig.cooldownSec * 1000;

    for (const s of sfpSummaries) {
      const { port, roadMetrics } = s;
      const portName = port.alias ? `${port.id} (${port.alias})` : port.id;

      if (
        pushConfig.highTempEnabled &&
        port.temperatureC !== null &&
        Number.isFinite(port.temperatureC) &&
        port.temperatureC >= pushConfig.highTempThresholdC
      ) {
        const key = `${port.id}:high-temp`;
        const last = lastPushedAtRef.current[key] ?? 0;
        if (now - last >= cooldownMs) {
          lastPushedAtRef.current[key] = now;
          const title = `SFP High-Temperature Alert: ${portName}`;
          const body = `Module temperature ${port.temperatureC.toFixed(1)}°C exceeded ${pushConfig.highTempThresholdC}°C threshold (${port.slotPort}).`;
          sendBrowserPushNotification(title, body, key);
          onNotify?.(`${title} — ${port.temperatureC.toFixed(1)}°C`);
        }
      }

      if (pushConfig.lowPowerEnabled && port.status === 'Up') {
        const eff = getEffectivePonThreshold(thresholds, port.id);
        const rxVal = port.rxPowerDbm ?? roadMetrics.oltRxDbm;
        const txVal = port.txPowerDbm ?? roadMetrics.sfpTxDbm;
        const minTx = port.group === 'PON' ? 1.5 : -8.5;
        const isLowRx = rxVal !== null && Number.isFinite(rxVal) && rxVal < eff.minRxDbm;
        const isLowTx = txVal !== null && Number.isFinite(txVal) && txVal < minTx;

        if (isLowRx || isLowTx) {
          const key = `${port.id}:low-power`;
          const last = lastPushedAtRef.current[key] ?? 0;
          if (now - last >= cooldownMs) {
            lastPushedAtRef.current[key] = now;
            const reasons: string[] = [];
            if (isLowRx && rxVal !== null) {
              reasons.push(`Rx ${rxVal.toFixed(2)} dBm (< ${eff.minRxDbm} dBm)`);
            }
            if (isLowTx && txVal !== null) {
              reasons.push(`Tx ${txVal > 0 ? '+' : ''}${txVal.toFixed(2)} dBm (< ${minTx} dBm)`);
            }
            const title = `SFP Low-Power Alert: ${portName}`;
            const body = `${reasons.join(' · ')} on ${port.slotPort}.`;
            sendBrowserPushNotification(title, body, key);
            onNotify?.(`${title} — ${reasons.join(', ')}`);
          }
        }
      }
    }
  }, [pushConfig, sfpSummaries, thresholds, onNotify]);

  const handleSendTestPush = useCallback(() => {
    const samplePort = sfpSummaries[0]?.port;
    const portLabel = samplePort
      ? samplePort.alias
        ? `${samplePort.id} (${samplePort.alias})`
        : samplePort.id
      : 'PON1';
    const enabledModes = [
      pushConfig.highTempEnabled ? `High-Temp ≥ ${pushConfig.highTempThresholdC}°C` : null,
      pushConfig.lowPowerEnabled ? `Low-Power < ${thresholds.defaultMinRxDbm} dBm` : null,
    ]
      .filter(Boolean)
      .join(' & ');
    const title = `SFP Alert Test: ${portLabel}`;
    const body = enabledModes
      ? `Monitoring active for ${enabledModes}.`
      : 'Enable High-Temp or Low-Power alerts to trigger automated notifications.';
    const sentNative = sendBrowserPushNotification(title, body, 'sfp-test-push');
    onNotify?.(
      sentNative
        ? `Test push notification sent (${enabledModes || 'No triggers enabled'}).`
        : `${title}: ${body}`
    );
  }, [sfpSummaries, pushConfig, thresholds.defaultMinRxDbm, onNotify]);

  return (
    <div id="sfp-telemetry" className="space-y-5">
      {/* Top Digital Display Board Header & Controls */}
      <div className="rounded-xl bg-[#140E38] border border-[#2C2366] px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-semibold text-white tracking-tight">
              SFP Digital Display Board &amp; Live Telemetry
            </h1>
            <span className="text-xs font-mono text-cyan-300 tabular-nums">
              {livePolling && !streamPaused ? 'Live 3.5s Sync' : 'Stream Paused'}
            </span>
          </div>
          <div className="text-xs text-[#9E97C8] flex flex-wrap items-center gap-2">
            <span>{activeSummary.port.label}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{activeSummary.port.speed}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {upSfpCount}/{sfpSummaries.length} SFP Links Up
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeSummary.activeCount}/{activeSummary.portOnus.length} ONUs Online
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Updated {latestTick.time}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* SFP Port Selector */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366] overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSelectedPortId('ALL')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedPortId === 'ALL'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              All SFPs
            </button>
            {fiberSfpPorts
              .filter((p) => (isUplinkPort(p) ? showUplinkRole : showAccessRole))
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPortId(p.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-mono font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedPortId === p.id
                      ? 'bg-cyan-600 text-white'
                      : p.status === 'Up'
                      ? 'text-emerald-300 hover:bg-white/[0.05]'
                      : 'text-slate-400 hover:bg-white/[0.05]'
                  }`}
                >
                  {p.id}
                </button>
              ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setAutoSystemEnabled((v) => !v);
              if (!autoSystemEnabled) setSelectedOnuId('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              autoSystemEnabled
                ? 'bg-cyan-600/25 border-cyan-400/55 text-cyan-200 hover:bg-cyan-600/35'
                : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8] hover:text-white'
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${autoSystemEnabled ? 'animate-spin' : ''}`}
              style={{ animationDuration: '5s' }}
            />
            <span>{autoSystemEnabled ? 'Auto System: ON' : 'Auto System: OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={pushConfig.enabled}
            onClick={() => void handleTogglePushEnabled(!pushConfig.enabled)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              pushConfig.enabled
                ? 'bg-violet-600/25 border-violet-400/55 text-violet-100 hover:bg-violet-600/35'
                : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8] hover:text-white'
            }`}
          >
            {pushConfig.enabled ? (
              <Bell className="w-3.5 h-3.5 text-violet-300" />
            ) : (
              <BellOff className="w-3.5 h-3.5" />
            )}
            <span>{pushConfig.enabled ? 'Push Alerts: ON' : 'Push Alerts: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!livePolling) {
                onToggleLivePolling();
                setStreamPaused(false);
              } else {
                setStreamPaused((p) => !p);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              livePolling && !streamPaused
                ? 'bg-emerald-600/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-600/30'
                : 'bg-amber-600/20 border-amber-400/45 text-amber-200 hover:bg-amber-600/30'
            }`}
          >
            {livePolling && !streamPaused ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Live</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume Live</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Glanceable 4-Column Aggregate Scoreboard Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Aggregate Total Bandwidth (DL / UL) */}
        <div className="rounded-xl bg-[#09061A] border border-cyan-500/35 px-4 py-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#9E97C8]">
            <span>Total Bandwidth (DL / UL)</span>
            <Gauge className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-cyan-300 tracking-tight">
                {totalDisp.value}
              </span>
              <span className="text-xs font-semibold text-cyan-400/80 uppercase">
                {totalDisp.unit}
              </span>
            </div>
            <span className="text-[11px] text-[#9E97C8]">
              {activeSummary.utilizationPct}% cap
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-[#1D1646]">
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <ArrowDown className="w-3 h-3" />
              DL {downDisp.value} {downDisp.unit}
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <ArrowUp className="w-3 h-3" />
              UL {upDisp.value} {upDisp.unit}
            </span>
          </div>
        </div>

        {/* 2. Optical Power: রোড আউট (Road Exit) ও OLT/ONU রিসিভ (Rx) */}
        <div className="rounded-xl bg-[#09061A] border border-[#2C2366] px-4 py-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#9E97C8]">
            <span>Optical Power (রোড আউট / রিসিভ)</span>
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-cyan-300 tracking-tight">
                {activeSummary.roadMetrics.roadExitDbm !== null
                  ? `${activeSummary.roadMetrics.roadExitDbm > 0 ? '+' : ''}${activeSummary.roadMetrics.roadExitDbm.toFixed(2)}`
                  : '--'}
              </span>
              <span className="text-[11px] font-semibold text-cyan-400/85">dBm রোড Out</span>
            </div>
            <span className="text-[11px] text-emerald-300 font-semibold">
              OLT Rx{' '}
              {(activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm) !== null
                ? `${(activeSummary.port.rxPowerDbm ?? activeSummary.roadMetrics.oltRxDbm)!.toFixed(1)}`
                : '--'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9E97C8] pt-1 border-t border-[#1D1646]">
            <span>
              SFP Tx:{' '}
              {activeSummary.roadMetrics.sfpTxDbm !== null
                ? `${activeSummary.roadMetrics.sfpTxDbm > 0 ? '+' : ''}${activeSummary.roadMetrics.sfpTxDbm.toFixed(2)} dBm${
                    activeSummary.roadMetrics.txIsEstimated ? ' (Est)' : ''
                  }`
                : '--'}
            </span>
            <span>
              ONU গড়:{' '}
              {activeSummary.avgOnuRxDbm !== null
                ? `${activeSummary.avgOnuRxDbm.toFixed(1)} dBm`
                : '--'}
            </span>
          </div>
        </div>

        {/* 3. Link Status, Ping & LOS */}
        <div
          className={`rounded-xl bg-[#09061A] border px-4 py-3.5 flex flex-col justify-between gap-2 ${
            activeSummary.losCount > 0 || activeSummary.port.status !== 'Up'
              ? 'border-rose-500/50'
              : 'border-[#2C2366]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[#9E97C8]">
            <span>Link Status, Ping &amp; LOS</span>
            {activeSummary.losCount > 0 || activeSummary.port.status !== 'Up' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            )}
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-bold tracking-tight ${
                  upSfpCount === sfpSummaries.length ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {upSfpCount}/{sfpSummaries.length}
              </span>
              <span className="text-xs font-semibold text-[#9E97C8] uppercase">Links Up</span>
            </div>
            <span
              className={`text-[11px] font-semibold ${
                activeSummary.losCount > 0 ? 'text-rose-300' : 'text-emerald-300'
              }`}
            >
              {activeSummary.losCount} LOS
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9E97C8] pt-1 border-t border-[#1D1646]">
            <span>
              Ping:{' '}
              {activeSummary.avgPingMs !== null && latestTick.avgPingMs !== null
                ? `${latestTick.avgPingMs.toFixed(1)}ms`
                : 'Timeout'}
            </span>
            <span>Loss: {activeSummary.avgPacketLossPct}%</span>
          </div>
        </div>

        {/* 4. Temperature, Fiber Length & TG-to-TG LOS */}
        <div
          className={`rounded-xl bg-[#09061A] border px-4 py-3.5 flex flex-col justify-between gap-2 ${
            activeSummary.faultSpanCount > 0 || activeSummary.maxSingleTjLossDb > 1.5
              ? 'border-amber-500/50'
              : 'border-[#2C2366]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[#9E97C8]">
            <span>Temp, Length &amp; TG-TG</span>
            <Thermometer className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-white tracking-tight">
                {activeSummary.port.temperatureC !== null
                  ? activeSummary.port.temperatureC.toFixed(1)
                  : '--'}
              </span>
              <span className="text-xs font-semibold text-[#9E97C8]">°C Avg</span>
            </div>
            <span className="text-[11px] text-[#9E97C8]">
              Peak {peakSfpTemp !== null ? `${peakSfpTemp.toFixed(1)}°C` : '--'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#9E97C8] pt-1 border-t border-[#1D1646]">
            <span>Max {activeSummary.maxLengthM.toLocaleString()}m</span>
            <span
              className={
                activeSummary.faultSpanCount > 0 || activeSummary.maxSingleTjLossDb > 1.5
                  ? 'text-rose-300 font-semibold'
                  : 'text-emerald-300'
              }
            >
              TG -{activeSummary.maxSingleTjLossDb.toFixed(2)}dB
              {activeSummary.faultSpanCount > 0 ? ` (${activeSummary.faultSpanCount}!)` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Detailed PON & SFP Stage Flow: Tx Launch -> রোডে বের হয়েছে (Road Exit) -> Receive (OLT/ONU Rx) · Length · Ping · BW */}
      <section
        aria-label="PON & SFP Optical Road Output and Receive Telemetry"
        className="rounded-xl bg-[#0D0926] border border-[#2C2366] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs sm:text-sm font-semibold text-white">
              {activeSummary.port.id === 'ALL'
                ? 'OLT PON ও SFP বিস্তারিত পাওয়ার ফ্লো (রোডে কত বের হয়েছে বনাম রিসিভ · Length · Ping · Bandwidth)'
                : `${activeSummary.port.label} (${activeSummary.port.slotPort}) — রোড আউটপুট, রিসিভ, Length, Ping ও Bandwidth`}
            </h2>
            <p className="text-[11px] text-[#9E97C8] mt-0.5">
              {activeSummary.roadMetrics.stageSummaryBn}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
              ODF/Patch Loss: -{activeSummary.roadMetrics.odfPatchLossDb.toFixed(2)} dB
            </span>
            {onOpenOpticalHealthDiagnostic && (
              <button
                type="button"
                onClick={() =>
                  onOpenOpticalHealthDiagnostic(
                    activeSummary.port.id === 'ALL'
                      ? fiberSfpPorts[0]?.id || 'PON1'
                      : activeSummary.port.id
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#18224D] hover:bg-[#233270] text-emerald-300 border border-emerald-500/45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Optical Health Diagnostic</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono tabular-nums">
          <div className="rounded-lg bg-[#09061A] border border-[#1E174B] p-3">
            <div className="text-[10.5px] font-sans text-[#9E97C8]">১. SFP মডিউল Tx</div>
            <div className="text-base font-bold text-white mt-0.5">
              {activeSummary.roadMetrics.sfpTxDbm !== null
                ? `${activeSummary.roadMetrics.sfpTxDbm > 0 ? '+' : ''}${activeSummary.roadMetrics.sfpTxDbm.toFixed(2)} dBm`
                : '--'}
            </div>
            <div className="text-[10px] text-[#8B83B8] mt-0.5">
              {activeSummary.port.temperatureC !== null
                ? `${activeSummary.port.temperatureC.toFixed(1)}°C · ${activeSummary.port.biasMa ?? '--'} mA`
                : 'OLT Rack Output'}
            </div>
          </div>

          <div className="rounded-lg bg-[#09061A] border border-cyan-500/40 p-3">
            <div className="text-[10.5px] font-sans text-cyan-200">২. রোডে বের হয়েছে (Road Out)</div>
            <div className="text-base font-bold text-cyan-300 mt-0.5">
              {activeSummary.roadMetrics.roadExitDbm !== null
                ? `${activeSummary.roadMetrics.roadExitDbm > 0 ? '+' : ''}${activeSummary.roadMetrics.roadExitDbm.toFixed(2)} dBm`
                : '--'}
            </div>
            <div className="text-[10px] text-[#9E97C8] mt-0.5">
              {activeSummary.roadMetrics.roadFirstTjDbm !== null
                ? `১ম TJ (${activeSummary.roadMetrics.firstTjDistanceM}m): ${activeSummary.roadMetrics.roadFirstTjDbm > 0 ? '+' : ''}${activeSummary.roadMetrics.roadFirstTjDbm.toFixed(2)} dBm`
                : 'ODF পর রোড ক্যাবল আউটপুট'}
            </div>
          </div>

          <div className="rounded-lg bg-[#09061A] border border-emerald-500/35 p-3">
            <div className="text-[10.5px] font-sans text-emerald-200">৩. রিসিভ পাওয়ার (OLT Rx)</div>
            <div className="text-base font-bold text-emerald-300 mt-0.5">
              {activeSummary.roadMetrics.oltRxDbm !== null
                ? `${activeSummary.roadMetrics.oltRxDbm.toFixed(2)} dBm`
                : '--'}
            </div>
            <div className="text-[10px] text-[#9E97C8] mt-0.5">
              {activeSummary.avgOnuRxDbm !== null
                ? `ONU গড় ${activeSummary.avgOnuRxDbm.toFixed(1)} / Min ${activeSummary.worstOnuRxDbm?.toFixed(1) ?? '--'} dBm`
                : activeSummary.roadMetrics.roadBudgetLossDb !== null
                ? `রোড লস -${activeSummary.roadMetrics.roadBudgetLossDb.toFixed(2)} dB`
                : 'Receive Level'}
            </div>
          </div>

          <div className="rounded-lg bg-[#09061A] border border-[#1E174B] p-3">
            <div className="text-[10.5px] font-sans text-[#9E97C8]">৪. ফাইবার দৈর্ঘ্য (Length)</div>
            <div className="text-base font-bold text-white mt-0.5">
              {activeSummary.maxLengthM > 0
                ? `${activeSummary.maxLengthM.toLocaleString()} m`
                : 'Not Set'}
            </div>
            <div className="text-[10px] text-[#8B83B8] mt-0.5">
              Trunk {activeSummary.trunkLengthM > 0 ? `${activeSummary.trunkLengthM}m` : '--'} · Avg {activeSummary.avgLengthM > 0 ? `${activeSummary.avgLengthM}m` : '--'}
            </div>
          </div>

          <div className="rounded-lg bg-[#09061A] border border-[#1E174B] p-3">
            <div className="text-[10.5px] font-sans text-[#9E97C8]">৫. পিং ও লস (Ping)</div>
            <div
              className={`text-base font-bold mt-0.5 ${
                activeSummary.avgPingMs === null
                  ? 'text-rose-300'
                  : activeSummary.avgPingMs > 18 || activeSummary.avgPacketLossPct > 1
                  ? 'text-amber-300'
                  : 'text-emerald-300'
              }`}
            >
              {activeSummary.avgPingMs !== null ? `${activeSummary.avgPingMs.toFixed(1)} ms` : 'Timeout'}
            </div>
            <div className="text-[10px] text-[#8B83B8] mt-0.5">
              Loss {activeSummary.avgPacketLossPct}% · {activeSummary.losCount} LOS
            </div>
          </div>

          <div className="rounded-lg bg-[#09061A] border border-[#1E174B] p-3">
            <div className="text-[10.5px] font-sans text-[#9E97C8]">৬. ব্যান্ডউইথ (BW)</div>
            <div className="text-base font-bold text-cyan-300 mt-0.5">
              {totalDisp.value} {totalDisp.unit}
            </div>
            <div className="text-[10px] text-[#8B83B8] mt-0.5">
              ↓{activeSummary.downloadMbps.toFixed(1)}M · ↑{activeSummary.uploadMbps.toFixed(1)}M
            </div>
          </div>
        </div>
      </section>

      {/* SFP Role Grouping & Category Visibility Bar (Uplink vs Access) */}
      <div
        role="region"
        aria-label="SFP Role Grouping and Category Filters"
        className="rounded-xl bg-[#140E38] border border-[#2C2366] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>SFP Card Role Grouping &amp; Category Visibility</span>
          </div>
          <p className="text-[11px] text-[#9E97C8]">
            Group SFP telemetry cards by Uplink vs Access roles and toggle category checkboxes to show or hide cards
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
              groupByRole
                ? 'bg-indigo-600/25 border-indigo-400/55 text-indigo-100'
                : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8] hover:text-white'
            }`}
          >
            <input
              type="checkbox"
              checked={groupByRole}
              onChange={(e) => setGroupByRole(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#4A3D99] bg-[#09061A] accent-cyan-500 cursor-pointer"
            />
            <span>Group by Role (Uplink vs Access)</span>
          </label>

          <div className="h-4 w-px bg-[#2C2366] hidden sm:block" aria-hidden="true" />

          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
              showUplinkRole
                ? 'bg-cyan-600/20 border-cyan-400/50 text-cyan-100'
                : 'bg-[#0D0926] border-[#2C2366] text-[#8B83B8] hover:text-white'
            }`}
          >
            <input
              type="checkbox"
              checked={showUplinkRole}
              onChange={(e) => setShowUplinkRole(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#4A3D99] bg-[#09061A] accent-cyan-400 cursor-pointer"
            />
            <Network className="w-3.5 h-3.5 text-cyan-400" />
            <span>Uplink</span>
            <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
              ({roleCounts.uplinkUp}/{roleCounts.uplinkTotal})
            </span>
          </label>

          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
              showAccessRole
                ? 'bg-violet-600/20 border-violet-400/50 text-violet-100'
                : 'bg-[#0D0926] border-[#2C2366] text-[#8B83B8] hover:text-white'
            }`}
          >
            <input
              type="checkbox"
              checked={showAccessRole}
              onChange={(e) => setShowAccessRole(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#4A3D99] bg-[#09061A] accent-violet-400 cursor-pointer"
            />
            <Layers className="w-3.5 h-3.5 text-violet-400" />
            <span>Access</span>
            <span className="font-mono text-[11px] text-violet-300 tabular-nums">
              ({roleCounts.accessUp}/{roleCounts.accessTotal})
            </span>
          </label>
        </div>
      </div>

      {/* Automated SFP Push Notifications Configuration Bar */}
      <div
        role="region"
        aria-label="Automated SFP Push Notification Configuration"
        className="rounded-xl bg-[#140E38] border border-[#2C2366] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-semibold text-white">
            {pushConfig.enabled ? (
              <Bell className="w-4 h-4 text-violet-400 shrink-0" />
            ) : (
              <BellOff className="w-4 h-4 text-[#8B83B8] shrink-0" />
            )}
            <span>Automated SFP Push Notifications</span>
            <span
              className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold border ${
                pushConfig.enabled
                  ? 'bg-violet-500/20 border-violet-400/45 text-violet-200'
                  : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8]'
              }`}
            >
              {pushConfig.enabled ? 'ENABLED' : 'DISABLED'}
            </span>
          </div>
          <p className="text-[11px] text-[#9E97C8]">
            Enable automated browser &amp; in-app alerts when any SFP module crosses high-temperature or low-power limits
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={pushConfig.enabled}
            onClick={() => void handleTogglePushEnabled(!pushConfig.enabled)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
              pushConfig.enabled
                ? 'bg-violet-600 border-violet-400 text-white hover:bg-violet-500'
                : 'bg-[#0D0926] border-[#2C2366] text-[#C4BEE8] hover:text-white hover:border-[#493BA8]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                pushConfig.enabled ? 'bg-emerald-300' : 'bg-slate-500'
              }`}
            />
            <span>{pushConfig.enabled ? 'Push Alerts Enabled' : 'Enable Push Alerts'}</span>
          </button>

          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
              pushConfig.highTempEnabled
                ? 'bg-amber-600/20 border-amber-400/50 text-amber-100'
                : 'bg-[#0D0926] border-[#2C2366] text-[#8B83B8] hover:text-white'
            } ${!pushConfig.enabled ? 'opacity-65' : ''}`}
          >
            <input
              type="checkbox"
              checked={pushConfig.highTempEnabled}
              onChange={(e) =>
                setPushConfig((prev) => ({ ...prev, highTempEnabled: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-[#4A3D99] bg-[#09061A] accent-amber-400 cursor-pointer"
            />
            <Thermometer className="w-3.5 h-3.5 text-amber-400" />
            <span>High-Temperature</span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-200">
              ≥
              <input
                type="number"
                min={40}
                max={90}
                step={1}
                aria-label="High temperature alert threshold in Celsius"
                value={pushConfig.highTempThresholdC}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  const val = Math.min(90, Math.max(40, Number(e.target.value) || 60));
                  setPushConfig((prev) => ({ ...prev, highTempThresholdC: val }));
                }}
                className="w-11 rounded bg-[#09061A] border border-[#342B75] px-1.5 py-0.5 text-center text-[11px] font-mono text-white"
              />
              °C
            </span>
          </label>

          <label
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition-colors ${
              pushConfig.lowPowerEnabled
                ? 'bg-rose-600/20 border-rose-400/50 text-rose-100'
                : 'bg-[#0D0926] border-[#2C2366] text-[#8B83B8] hover:text-white'
            } ${!pushConfig.enabled ? 'opacity-65' : ''}`}
          >
            <input
              type="checkbox"
              checked={pushConfig.lowPowerEnabled}
              onChange={(e) =>
                setPushConfig((prev) => ({ ...prev, lowPowerEnabled: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-[#4A3D99] bg-[#09061A] accent-rose-400 cursor-pointer"
            />
            <Zap className="w-3.5 h-3.5 text-rose-400" />
            <span>Low-Power</span>
            <span className="font-mono text-[11px] text-rose-200 tabular-nums">
              (&lt;{thresholds.defaultMinRxDbm} dBm Rx)
            </span>
          </label>

          {notifPermission === 'default' && (
            <button
              type="button"
              onClick={() => void handleRequestPushPermission()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-cyan-600/25 hover:bg-cyan-600/35 border border-cyan-400/50 text-cyan-200 cursor-pointer"
            >
              Allow Browser Push
            </button>
          )}

          <button
            type="button"
            onClick={handleSendTestPush}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#1F184D] hover:bg-[#2C2366] border border-[#3E3394] text-cyan-200 cursor-pointer"
          >
            Test Alert
          </button>
        </div>
      </div>

      {/* OLT Uplinks Complete Information Panel (Length, Power, Bandwidth Down/Up, Ping, TG-to-TG) */}
      {showUplinkRole && (
      <section
        aria-label="OLT Uplinks Information"
        className="rounded-xl bg-[#140E38] border border-cyan-500/35 p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Network className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm sm:text-base font-semibold text-white">
                OLT Uplinks Information (Length · Power · BW Down/Up · Ping · TG to TG)
              </h2>
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-mono text-cyan-200">
                {uplinkSummaries.filter((u) => u.isUp).length}/{uplinkSummaries.length} Active
              </span>
            </div>
            <p className="text-xs text-[#9E97C8]">
              প্রতিটি OLT আপলিংক পোর্টের কেবল দৈর্ঘ্য (Length), অপটিক্যাল পাওয়ার (Tx/Rx dBm), Download/Upload ব্যান্ডউইথ, Ping ও TG-to-TG স্প্যান রিপোর্ট
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPortInsights && (
              <button
                type="button"
                onClick={() => onOpenPortInsights()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 border border-cyan-400/60 text-white cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Port Insights</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCopperUplinks((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                showCopperUplinks
                  ? 'bg-violet-600/30 border-violet-400/50 text-violet-100'
                  : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8] hover:text-white'
              }`}
            >
              {showCopperUplinks ? 'Hide Copper GE' : 'Show Copper GE (GE1–GE4)'}
            </button>
            <button
              type="button"
              onClick={runUplinkPingProbe}
              disabled={pingChecking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600/25 hover:bg-cyan-600/35 border border-cyan-400/50 text-cyan-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pingChecking ? 'animate-spin' : ''}`} />
              <span>{pingChecking ? 'Pinging...' : 'Ping Uplinks Now'}</span>
            </button>
          </div>
        </div>

        {/* Highlight Cards for Active / Fiber Uplinks */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {uplinkSummaries
            .filter((u) => showCopperUplinks || u.isFiber || u.isUp)
            .map((u) => {
              const isSelected = selectedPortId === u.port.id;
              return (
                <div key={u.port.id} className="flex flex-col gap-1.5 min-w-0">
                  {!readOnly && onUpdatePort && (
                    <PortAliasBar port={u.port} onSaveAlias={handleSavePortAlias} />
                  )}
                  <div
                    className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 flex-1 transition-colors ${
                      isSelected
                        ? 'bg-[#120D35] border-cyan-400/80 ring-1 ring-cyan-400/25'
                        : u.isUp
                        ? 'bg-[#09061A] border-emerald-500/40 hover:border-cyan-400/60'
                        : 'bg-[#09061A] border-[#261E58] hover:border-[#493BA8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPortId(u.port.id);
                          setGraphMode('tg_los');
                        }}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-sm font-bold text-white">
                            {u.port.label}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold uppercase tracking-wide bg-cyan-500/15 text-cyan-200 border border-cyan-400/35">
                            Uplink
                          </span>
                          <span className="text-[10.5px] font-mono text-[#9E97C8]">
                            ({u.port.slotPort})
                          </span>
                        </div>
                        <div className="text-[11px] text-[#B5AFDA] truncate mt-0.5">
                          {u.port.alias ? (
                            <span className="text-cyan-300 font-medium">{u.port.alias} · </span>
                          ) : null}
                          {u.peerName}
                        </div>
                      </button>
                    <span
                      className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold shrink-0 ${
                        u.isUp
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                          : 'bg-slate-700/35 text-slate-300 border border-slate-600/40'
                      }`}
                    >
                      {u.port.status.toUpperCase()} · {u.port.speed}
                    </span>
                  </div>

                  {/* 5-Metric Uplink Grid: Bandwidth DL/UL, Power, Length, Ping, TG-to-TG */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#1D1646] text-[11px] font-mono tabular-nums">
                    <div>
                      <div className="text-[10px] text-[#8B83B8]">Bandwidth (↓DL / ↑UL)</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-emerald-300 font-semibold">↓{u.downloadMbps.toFixed(1)}M</span>
                        <span className="text-amber-300 font-semibold">↑{u.uploadMbps.toFixed(1)}M</span>
                      </div>
                      <div className="text-[10px] text-cyan-300">
                        Total {u.totalMbps.toFixed(1)}M ({u.utilizationPct}%)
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-[#8B83B8]">Optical Cable (Tx / Rx)</div>
                      <div className="mt-0.5 text-white font-semibold">
                        {u.isFiber
                          ? `Tx ${
                              u.txPowerDbm !== null
                                ? `${u.txPowerDbm > 0 ? '+' : ''}${u.txPowerDbm.toFixed(2)}`
                                : '--'
                            } / Rx ${u.rxPowerDbm !== null ? u.rxPowerDbm.toFixed(2) : '--'} dBm`
                          : 'Copper UTP'}
                      </div>
                      <div className="text-[10px] text-[#9E97C8]">
                        {u.isFiber
                          ? `Road Out ${
                              u.isUp && u.txPowerDbm !== null
                                ? `${(u.txPowerDbm - 0.5).toFixed(2)}dBm`
                                : '--'
                            }`
                          : 'Passive'}
                        {u.temperatureC !== null ? ` · ${u.temperatureC.toFixed(1)}°C` : ''}
                        {u.opticalBudgetLossDb !== null ? ` · Loss -${u.opticalBudgetLossDb}dB` : ''}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-[#8B83B8]">Length &amp; Ping</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="text-cyan-200 font-semibold">
                          {u.lengthMeters > 0
                            ? `${u.lengthMeters} m${u.lengthSource === 'optical-estimated' ? ' (Est.)' : ''}`
                            : 'Not Set'}
                        </span>
                        <span className="text-[#6F679E]">·</span>
                        <span
                          className={
                            u.pingMs === null
                              ? 'text-rose-300 font-semibold'
                              : u.pingMs > 18
                              ? 'text-amber-300 font-semibold'
                              : 'text-emerald-300 font-semibold'
                          }
                        >
                          {u.pingMs !== null ? `${u.pingMs} ms` : u.pingStatus}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#9E97C8]">
                        Loss {u.packetLossPct}% · CRC {u.port.crcErrors}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-[#8B83B8]">TG to TG Span</div>
                      <div
                        className={`mt-0.5 font-semibold truncate ${
                          u.faultLocalization.hasFault || u.faultSpanCount > 0
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }`}
                        title={u.faultLocalization.detail}
                      >
                        {u.faultLocalization.estimatedFaultMeter !== null
                          ? `Fault ~${u.faultLocalization.estimatedFaultMeter}m`
                          : u.tgBoxes.length > 0
                          ? `${u.tgBoxes.length} Hops (-${u.totalTgLossDb}dB)`
                          : 'Standby'}
                      </div>
                      <div
                        className={`text-[10px] truncate ${
                          u.faultLocalization.hasFault ? 'text-rose-200/90' : 'text-[#9E97C8]'
                        }`}
                        title={u.faultLocalization.title}
                      >
                        {u.faultLocalization.hasFault
                          ? u.faultLocalization.title
                          : u.tgPathSummary}
                      </div>
                    </div>
                  </div>

                  {u.isFiber && (
                    <RxPowerSparkline
                      portId={u.port.id}
                      isUp={u.isUp}
                      series={rx30mSeriesByPortId[u.port.id] ?? []}
                      fallbackRxDbm={u.rxPowerDbm}
                      fallbackTxDbm={u.txPowerDbm}
                      minRxThresholdDbm={thresholds.defaultMinRxDbm}
                      minTxThresholdDbm={-8.5}
                      compact
                      label="30m RX / TX"
                      isLive={livePolling && !streamPaused}
                    />
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1D1646] text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPortId(u.port.id);
                        setGraphMode('tg_los');
                      }}
                      className="text-cyan-300 hover:text-cyan-200 font-medium cursor-pointer"
                    >
                      Inspect TG Path →
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onOpenPortInsights && (
                        <button
                          type="button"
                          onClick={() => onOpenPortInsights(u.port.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-400/40 cursor-pointer"
                        >
                          <Activity className="w-3 h-3" />
                          <span>Insights</span>
                        </button>
                      )}
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => openUplinkEditor(u)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-indigo-100 border border-[#3E3394] cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit Length / TG</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDiagnosticsPortId(u.port.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#18224D] hover:bg-[#233270] text-emerald-200 border border-emerald-500/40 font-semibold cursor-pointer"
                      >
                        <Stethoscope className="w-3 h-3" />
                        <span>Diagnostics</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedPortId(u.port.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1F184D] hover:bg-[#2C2366] text-cyan-200 border border-[#3E3394] font-semibold cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" />
                        <span>Expand</span>
                      </button>
                    </div>
                  </div>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Inline Uplink Length, Ping Target & TG-to-TG Editor */}
        {!readOnly && editingUplinkId && (
          <form
            onSubmit={handleSaveUplinkEditor}
            className="rounded-xl bg-[#0D0926] border border-cyan-400/50 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Ruler className="w-4 h-4 text-cyan-400" />
                <span>Configure {editingUplinkId} — Uplink Length, Ping Peer &amp; TG-to-TG Spans</span>
              </div>
              <button
                type="button"
                onClick={() => setEditingUplinkId(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[#9E97C8] mb-1">Peer / Core Link Name</label>
                <input
                  type="text"
                  value={draftPeerName}
                  onChange={(e) => setDraftPeerName(e.target.value)}
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="block text-[#9E97C8] mb-1">Target Ping IP / Gateway</label>
                <input
                  type="text"
                  value={draftTargetIp}
                  onChange={(e) => setDraftTargetIp(e.target.value)}
                  placeholder="e.g. 103.158.206.1"
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-[#9E97C8] mb-1">Measured Cable Length (meters)</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={draftLengthM}
                  onChange={(e) => setDraftLengthM(e.target.value)}
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 font-mono text-cyan-200"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#B5AFDA] font-medium">TG-to-TG Fiber Trunk Hops</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraftTgHops((prev) => [
                      ...prev,
                      {
                        id: `${editingUplinkId}-tg-${prev.length + 1}`,
                        label: `TG${prev.length + 1}`,
                        location: 'Joint / ODF',
                        distanceMeters: Math.max(5, Number(draftLengthM) || 25),
                        spliceLossDb: 0.35,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-400/40 text-emerald-200 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add TG Hop</span>
                </button>
              </div>
              <div className="space-y-2">
                {draftTgHops.map((hop, idx) => (
                  <div
                    key={hop.id || idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs"
                  >
                    <input
                      type="text"
                      value={hop.label}
                      onChange={(e) =>
                        setDraftTgHops((prev) =>
                          prev.map((h, i) => (i === idx ? { ...h, label: e.target.value } : h))
                        )
                      }
                      placeholder="TG Label"
                      className="sm:col-span-3 rounded bg-[#140E38] border border-[#342B75] px-2 py-1 text-white font-mono"
                    />
                    <input
                      type="text"
                      value={hop.location}
                      onChange={(e) =>
                        setDraftTgHops((prev) =>
                          prev.map((h, i) => (i === idx ? { ...h, location: e.target.value } : h))
                        )
                      }
                      placeholder="Location / Peer"
                      className="sm:col-span-4 rounded bg-[#140E38] border border-[#342B75] px-2 py-1 text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      value={hop.distanceMeters}
                      onChange={(e) =>
                        setDraftTgHops((prev) =>
                          prev.map((h, i) =>
                            i === idx ? { ...h, distanceMeters: Number(e.target.value) } : h
                          )
                        )
                      }
                      placeholder="Dist (m)"
                      className="sm:col-span-2 rounded bg-[#140E38] border border-[#342B75] px-2 py-1 text-cyan-200 font-mono"
                    />
                    <input
                      type="number"
                      step="0.05"
                      min={0}
                      value={hop.spliceLossDb ?? 0.35}
                      onChange={(e) =>
                        setDraftTgHops((prev) =>
                          prev.map((h, i) =>
                            i === idx ? { ...h, spliceLossDb: Number(e.target.value) } : h
                          )
                        )
                      }
                      placeholder="Loss dB"
                      className="sm:col-span-2 rounded bg-[#140E38] border border-[#342B75] px-2 py-1 text-amber-200 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraftTgHops((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="sm:col-span-1 inline-flex items-center justify-center p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                      aria-label="Remove hop"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingUplinkId(null)}
                className="px-3 py-1.5 rounded-lg text-xs text-[#9E97C8] hover:text-white bg-[#140E38] border border-[#2C2366] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Uplink Telemetry</span>
              </button>
            </div>
          </form>
        )}

        {/* Complete Uplink Telemetry Table (All GE_SFP, XGE & Copper Uplink Ports) */}
        <div className="overflow-x-auto rounded-lg border border-[#251E58] bg-[#09061A]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#110C2E] text-[#9E97C8]">
              <tr>
                <th className="px-3 py-2 font-medium">Uplink Port</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Length</th>
                <th className="px-3 py-2 font-medium text-right">Power (Tx / Rx)</th>
                <th className="px-3 py-2 font-medium text-right">↓ Down / ↑ Up</th>
                <th className="px-3 py-2 font-medium text-right">Ping / Loss</th>
                <th className="px-3 py-2 font-medium">TG to TG Path</th>
                <th className="px-3 py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D1646] font-mono tabular-nums">
              {uplinkSummaries
                .filter((u) => showCopperUplinks || u.isFiber || u.isUp)
                .map((u) => (
                  <tr
                    key={u.port.id}
                    onClick={() => {
                      setSelectedPortId(u.port.id);
                      setGraphMode('tg_los');
                    }}
                    className={`cursor-pointer transition-colors ${
                      selectedPortId === u.port.id ? 'bg-cyan-500/15' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <td className="px-3 py-2">
                      <div className="font-semibold text-white">
                        {u.port.label} <span className="text-[10px] text-[#8B83B8]">({u.port.id})</span>
                      </div>
                      <div className="text-[10.5px] font-sans text-[#9E97C8]">
                        {u.peerName} · {u.port.slotPort}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={u.isUp ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                        {u.isUp ? `● Up (${u.port.speed})` : `○ ${u.port.status}`}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-cyan-200">
                      {u.lengthMeters > 0
                        ? `${u.lengthMeters.toLocaleString()} m${
                            u.lengthSource === 'optical-estimated' ? ' (Est)' : ''
                          }`
                        : 'Not Set'}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-200">
                      {u.isFiber ? (
                        <div>
                          <div className="text-cyan-300 font-semibold">
                            রোড Out {u.isUp && u.txPowerDbm !== null ? `${(u.txPowerDbm - 0.5).toFixed(2)}` : '--'} / Rx{' '}
                            {u.rxPowerDbm !== null ? `${u.rxPowerDbm.toFixed(2)}` : '--'} dBm
                          </div>
                          <div className="text-[10px] text-[#8B83B8]">
                            SFP Tx {u.txPowerDbm !== null ? `${u.txPowerDbm.toFixed(2)} dBm` : '--'}
                            {u.opticalBudgetLossDb !== null ? ` · Loss -${u.opticalBudgetLossDb}dB` : ''}
                          </div>
                        </div>
                      ) : (
                        'UTP Copper'
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="text-emerald-300">↓{u.downloadMbps.toFixed(1)}</span>
                      {' / '}
                      <span className="text-amber-300">↑{u.uploadMbps.toFixed(1)}</span>
                      <span className="text-[#8B83B8]"> M</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={
                          u.pingMs === null
                            ? 'text-rose-300'
                            : u.pingMs > 18
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }
                      >
                        {u.pingMs !== null ? `${u.pingMs}ms` : 'Timeout'}
                      </span>
                      <span className="text-[#8B83B8]"> ({u.packetLossPct}%)</span>
                    </td>
                    <td className="px-3 py-2 font-sans text-[11px]">
                      <div className="text-slate-200 truncate max-w-[230px]" title={u.tgPathSummary}>
                        {u.tgPathSummary}
                      </div>
                      <div
                        className={`font-mono text-[10px] ${
                          u.faultSpanCount > 0 ? 'text-rose-300' : 'text-emerald-300'
                        }`}
                      >
                        {u.tgBoxes.length > 0
                          ? `Total Loss -${u.totalTgLossDb.toFixed(2)} dB · Max -${u.maxSingleTgLossDb.toFixed(2)} dB`
                          : 'No active trunk'}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        {onOpenPortInsights && (
                          <button
                            type="button"
                            onClick={() => onOpenPortInsights(u.port.id)}
                            className="px-2 py-1 rounded bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-400/40 text-[11px] cursor-pointer"
                          >
                            Insights
                          </button>
                        )}
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => openUplinkEditor(u)}
                            className="px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] text-[11px] cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* Primary Centerpiece: Recharts Streaming Digital Display Grid for Every Fiber SFP Port */}
      <SfpDigitalDisplayBoard
        sfpSummaries={sfpSummaries.map((s) => ({
          port: s.port,
          downloadMbps: s.downloadMbps,
          uploadMbps: s.uploadMbps,
          totalMbps: s.totalMbps,
          ratedMbps: s.ratedMbps,
          utilizationPct: s.utilizationPct,
          activeCount: s.activeCount,
          losCount: s.losCount,
          portOnusCount: s.portOnus.length,
          maxLengthM: s.maxLengthM,
          trunkLengthM: s.trunkLengthM,
          avgLengthM: s.avgLengthM,
          sfpTxDbm: s.roadMetrics.sfpTxDbm,
          oltRxDbm: s.roadMetrics.oltRxDbm,
          txIsEstimated: s.roadMetrics.txIsEstimated,
          roadExitDbm: s.roadMetrics.roadExitDbm,
          maxSingleTjLossDb: s.maxSingleTjLossDb,
          faultSpanCount: s.faultSpanCount,
          avgPingMs: s.avgPingMs,
          avgPacketLossPct: s.avgPacketLossPct,
          hasIssue: s.hasIssue,
        }))}
        ponHistory={ponHistory}
        thresholds={thresholds}
        selectedPortId={selectedPortId}
        onSelectPortId={setSelectedPortId}
        onExpandPort={setExpandedPortId}
        onDiagnosticsPort={setDiagnosticsPortId}
        onSaveAlias={!readOnly && onUpdatePort ? handleSavePortAlias : undefined}
        isStreaming={livePolling && !streamPaused}
        groupByRole={groupByRole}
        showUplinkRole={showUplinkRole}
        showAccessRole={showAccessRole}
      />

      {/* Real-Time Per-SFP OpticalPowerMeter Gauges */}
      <OpticalPowerMeter
        ports={fiberSfpPorts}
        ponHistory={ponHistory}
        fallbackRxByPortId={fallbackRxByPortId}
        thresholds={thresholds}
        selectedPortId={selectedPortId}
        onSelectPortId={setSelectedPortId}
        onExpandPort={setExpandedPortId}
        onDiagnosticsPort={setDiagnosticsPortId}
        onSaveAlias={!readOnly && onUpdatePort ? handleSavePortAlias : undefined}
        isStreaming={livePolling && !streamPaused}
        isDemoMode={isDemoMode}
        groupByRole={groupByRole}
        showUplinkRole={showUplinkRole}
        showAccessRole={showAccessRole}
      />

      {/* Primary Live Digital Graph Viewport */}
      <div className="rounded-xl bg-[#140E38] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Live Digital Graph Telemetry
            </h2>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              {graphMode === 'bandwidth'
                ? 'রিয়েল-টাইম Total Bandwidth, Download ও Upload Mbps গ্রাফ'
                : graphMode === 'power'
                ? 'SFP Tx Power, OLT Rx Power এবং Worst ONU Rx Power (dBm) লাইভ চার্ট'
                : graphMode === 'ping_los'
                ? 'প্রতিটি SFP পোর্টের Ping (ms), Packet Loss (%), LOS সংখ্যা ও TG-to-TG ম্যাক্স লস অটো গ্রাফ'
                : 'TG-to-TG ফাইবার পাথ অ্যাটেনুয়েশন ও প্রতি জয়েন্ট (TJ Box) লস ওয়াটারফল'}
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0D0926] border border-[#2C2366]">
            <button
              type="button"
              onClick={() => setGraphMode('bandwidth')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                graphMode === 'bandwidth'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Total / Down / Up BW
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('power')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                graphMode === 'power'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Optical Power (dBm)
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('ping_los')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                graphMode === 'ping_los'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Ping, LOS &amp; TG-TG
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('tg_los')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                graphMode === 'tg_los'
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              TG to TG LOS Profile
            </button>
          </div>
        </div>

        {/* Chart Legend Summary (Unboxed Typography) */}
        <div className="flex flex-wrap items-center gap-5 text-xs font-mono tabular-nums text-[#C4BEE8]">
          {graphMode === 'bandwidth' && (
            <>
              <span className="text-cyan-300">● Total: {latestTick.totalMbps.toFixed(1)} Mbps</span>
              <span className="text-emerald-300">● Download: {latestTick.downloadMbps.toFixed(1)} Mbps</span>
              <span className="text-amber-300">● Upload: {latestTick.uploadMbps.toFixed(1)} Mbps</span>
            </>
          )}
          {graphMode === 'power' && (
            <>
              <span className="text-emerald-300">
                ● SFP Tx:{' '}
                {latestTick.txPowerDbm !== null ? `${latestTick.txPowerDbm.toFixed(2)} dBm` : '--'}
              </span>
              <span className="text-cyan-300">
                ● OLT Rx:{' '}
                {latestTick.rxPowerDbm !== null ? `${latestTick.rxPowerDbm.toFixed(2)} dBm` : '--'}
              </span>
              <span className="text-rose-300">
                ● Worst ONU Rx:{' '}
                {latestTick.worstOnuRxDbm !== null
                  ? `${latestTick.worstOnuRxDbm.toFixed(2)} dBm`
                  : '--'}
              </span>
            </>
          )}
          {graphMode === 'ping_los' && (
            <>
              <span className="text-emerald-300">■ Avg Ping (ms)</span>
              <span className="text-amber-300">■ LOS ONUs</span>
              <span className="text-rose-300">● TG-to-TG Max Loss (dB)</span>
              <span className="text-cyan-300">● Packet Loss (%)</span>
            </>
          )}
          {graphMode === 'tg_los' && inspectedEntry && (
            <>
              <span className="text-cyan-300">● Measured dBm ({inspectedEntry.onu.name})</span>
              <span className="text-slate-300">-- Expected dBm</span>
              <span className="text-rose-300">■ TG-to-TG Hop Loss (dB)</span>
              {autoSystemEnabled && autoProblemQueue.length > 0 && (
                <span className="text-amber-300">
                  · Auto Scan {(autoScanIndex % autoProblemQueue.length) + 1}/{autoProblemQueue.length}
                </span>
              )}
            </>
          )}
          {graphMode === 'tg_los' && !inspectedEntry && inspectedUplinkSummary && (
            <>
              <span className="text-cyan-300">
                ● Uplink Path ({inspectedUplinkSummary.port.label} · {inspectedUplinkSummary.lengthMeters}m)
              </span>
              <span className="text-slate-300">-- Expected dBm</span>
              <span className="text-rose-300">
                ■ TG-to-TG Hop Loss (Total -{inspectedUplinkSummary.totalTgLossDb.toFixed(2)} dB)
              </span>
            </>
          )}
        </div>

        <div className="h-[290px] w-full rounded-lg bg-[#09061A] border border-[#241C55] p-3">
          {graphMode === 'bandwidth' ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={streamBuffer} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="sfpTotalGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="sfpDownGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                <XAxis
                  dataKey="time"
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                />
                <YAxis
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" M"
                  width={56}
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
                  fill="url(#sfpTotalGrad)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="downloadMbps"
                  name="Download (Mbps)"
                  stroke="#10B981"
                  strokeWidth={2}
                  fill="url(#sfpDownGrad)"
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="uploadMbps"
                  name="Upload (Mbps)"
                  stroke="#F59E0B"
                  strokeWidth={1.8}
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : graphMode === 'power' ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={streamBuffer} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                <XAxis
                  dataKey="time"
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                />
                <YAxis
                  domain={[-35, 10]}
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" dBm"
                  width={62}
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
                <ReferenceLine y={-27} stroke="#F43F5E" strokeDasharray="4 4" label={{ value: 'LOS -27 dBm', fill: '#FDA4AF', fontSize: 10 }} />
                <Line
                  type="monotone"
                  dataKey="txPowerDbm"
                  name="SFP Tx (dBm)"
                  stroke="#10B981"
                  strokeWidth={2.2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="rxPowerDbm"
                  name="OLT Rx (dBm)"
                  stroke="#06B6D4"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="worstOnuRxDbm"
                  name="Worst ONU Rx (dBm)"
                  stroke="#F43F5E"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : graphMode === 'ping_los' ? (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={portDiagnosticChartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                <XAxis
                  dataKey="portId"
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                />
                <YAxis
                  yAxisId="ping"
                  tick={{ fill: '#6EE7B7', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" ms"
                  width={56}
                />
                <YAxis
                  yAxisId="loss"
                  orientation="right"
                  tick={{ fill: '#FDA4AF', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" dB"
                  width={54}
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
                  yAxisId="loss"
                  y={1.5}
                  stroke="#F43F5E"
                  strokeDasharray="4 4"
                  label={{ value: 'TG Loss >1.5 dB', fill: '#FDA4AF', fontSize: 10 }}
                />
                <Bar
                  yAxisId="ping"
                  dataKey="pingMs"
                  name="Avg Ping (ms)"
                  fill="#10B981"
                  fillOpacity={0.65}
                  radius={[4, 4, 0, 0]}
                  barSize={22}
                />
                <Bar
                  yAxisId="loss"
                  dataKey="losCount"
                  name="LOS ONUs"
                  fill="#F59E0B"
                  fillOpacity={0.7}
                  radius={[4, 4, 0, 0]}
                  barSize={18}
                />
                <Line
                  yAxisId="loss"
                  type="monotone"
                  dataKey="tgMaxLossDb"
                  name="TG-TG Max Loss (dB)"
                  stroke="#F43F5E"
                  strokeWidth={2.4}
                  dot={{ r: 4, fill: '#F43F5E' }}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="ping"
                  type="monotone"
                  dataKey="packetLossPct"
                  name="Packet Loss (%)"
                  stroke="#06B6D4"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#06B6D4' }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : tgWaterfallData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={tgWaterfallData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#221B4D" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                />
                <YAxis
                  yAxisId="power"
                  domain={[-38, 10]}
                  tick={{ fill: '#8B83B8', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" dBm"
                  width={62}
                />
                <YAxis
                  yAxisId="loss"
                  orientation="right"
                  domain={[0, 25]}
                  tick={{ fill: '#FDA4AF', fontSize: 11, fontFamily: 'monospace' }}
                  stroke="#2B2264"
                  unit=" dB"
                  width={54}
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
                <ReferenceLine yAxisId="power" y={-27} stroke="#F43F5E" strokeDasharray="4 4" />
                <Bar
                  yAxisId="loss"
                  dataKey="hopLossDb"
                  name="Hop Loss (dB)"
                  fill="#F43F5E"
                  fillOpacity={0.45}
                  radius={[4, 4, 0, 0]}
                  barSize={24}
                />
                <Line
                  yAxisId="power"
                  type="monotone"
                  dataKey="expectedDbm"
                  name="Expected (dBm)"
                  stroke="#94A3B8"
                  strokeDasharray="5 5"
                  strokeWidth={1.8}
                  dot={{ r: 3 }}
                />
                <Line
                  yAxisId="power"
                  type="monotone"
                  dataKey="measuredDbm"
                  name="Measured (dBm)"
                  stroke="#06B6D4"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#06B6D4' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-[#8B83B8]">
              এই SFP পোর্টে এখনো কোনো ONU বা TG-to-TG পাথ পাওয়া যায়নি।
            </div>
          )}
        </div>
      </div>

      {/* 15-Minute Multi-Line Optical Power (dBm) & Temperature (°C) Streaming Chart Synced to ponTrafficHistory (3.5s) */}
      <SfpStreamingChart
        ponTrafficHistory={ponHistory}
        fiberSfpPorts={fiberSfpPorts}
        selectedPortId={selectedPortId}
        onSelectPortId={setSelectedPortId}
        livePolling={livePolling}
        onToggleLivePolling={onToggleLivePolling}
      />

      {/* Dedicated Per-SFP Port Live Multi-Metric Stream (Optical Power dBm, Temperature °C, Bandwidth Mbps) */}
      <SfpPortLiveTelemetryGraph
        sfpSummaries={sfpSummaries}
        ponHistory={ponHistory}
        selectedPortId={selectedPortId}
        onSelectPortId={setSelectedPortId}
        isStreaming={livePolling && !streamPaused}
        isDemoMode={isDemoMode}
      />

      {/* Bottom Split: Left = TG to TG LOS Path Diagnostics | Right = All SFP Transceivers Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: TG to TG LOS Diagnostics */}
        <div className="xl:col-span-5 rounded-xl bg-[#140E38] border border-[#2C2366] p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                TG to TG LOS Segment Inspector
              </h3>
              <p className="text-xs text-[#9E97C8]">
                প্রতিটি TJ জয়েন্টের ইন/আউট পাওয়ার, দূরত্ব ও ফল্ট শনাক্তকরণ
              </p>
            </div>
            {inspectedEntry && (
              <div className="flex items-center gap-1.5">
                {onInspectLine && (
                  <button
                    type="button"
                    onClick={() => onInspectLine(inspectedEntry.onu)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Inspect</span>
                  </button>
                )}
                {onOpenFiberAudit && (
                  <button
                    type="button"
                    onClick={() => onOpenFiberAudit(inspectedEntry.onu.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Audit</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-cyan-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={onuFilter}
                onChange={(e) => setOnuFilter(e.target.value)}
                placeholder="Filter ONU name or MAC..."
                className="w-full rounded-lg bg-[#0D0926] border border-[#2C2366] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6]"
              />
            </div>
            <select
              value={inspectedEntry?.onu.id || ''}
              onChange={(e) => setSelectedOnuId(e.target.value)}
              className="w-full rounded-lg bg-[#0D0926] border border-[#2C2366] px-2.5 py-1.5 text-xs font-mono text-white"
            >
              {sortedOnuAnalyses.length === 0 ? (
                <option value="">No ONUs on this SFP</option>
              ) : (
                sortedOnuAnalyses.map(({ onu, analysis }) => {
                  const maxTj = Math.max(0, ...analysis.tjBoxes.map((t) => t.lossDb));
                  return (
                    <option key={onu.id} value={onu.id}>
                      {onu.ponPortId} · {onu.name} ({onu.status} · Max {maxTj.toFixed(1)} dB)
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {/* Auto-Detected TG to TG LOS & Ping Problem Feed */}
          {autoProblemQueue.length > 0 && (
            <div className="rounded-lg bg-[#09061A] border border-rose-500/35 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-rose-300 font-semibold">
                  Auto System Detected: {autoProblemQueue.length} Problem(s)
                </span>
                {selectedOnuId && (
                  <button
                    type="button"
                    onClick={() => setSelectedOnuId('')}
                    className="text-cyan-300 hover:underline cursor-pointer"
                  >
                    Resume Auto-Cycle
                  </button>
                )}
              </div>
              <div className="max-h-28 overflow-y-auto divide-y divide-[#1D1646] text-[11px] font-mono">
                {autoProblemQueue.slice(0, 6).map((item) => {
                  const isCurrent = inspectedEntry?.onu.id === item.onu.id;
                  return (
                    <button
                      key={item.onu.id}
                      type="button"
                      onClick={() => {
                        setSelectedOnuId(item.onu.id);
                        setGraphMode('tg_los');
                      }}
                      className={`w-full text-left py-1.5 px-1.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isCurrent ? 'bg-cyan-500/15 text-white' : 'text-[#C4BEE8] hover:bg-white/[0.03]'
                      }`}
                    >
                      <span className="truncate">
                        {item.onu.ponPortId} · {item.onu.name}
                      </span>
                      <span
                        className={`shrink-0 ${
                          item.severity === 'critical' ? 'text-rose-300' : 'text-amber-300'
                        }`}
                      >
                        {item.issueTitle}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {inspectedEntry ? (
            <div className="flex-1 flex flex-col gap-2">
              <div className="text-xs font-mono text-[#9E97C8] flex flex-wrap items-center gap-2 pb-1 border-b border-[#251E58] tabular-nums">
                <span className="text-white font-semibold">{inspectedEntry.onu.name}</span>
                <span aria-hidden="true">·</span>
                <span>{inspectedEntry.analysis.cableLengthMeters}m</span>
                <span aria-hidden="true">·</span>
                <span>
                  Ping:{' '}
                  {inspectedEntry.analysis.pingLatencyMs !== null
                    ? `${inspectedEntry.analysis.pingLatencyMs}ms`
                    : 'Timeout'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Split {inspectedEntry.analysis.effectiveSplitterRatio}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    inspectedEntry.analysis.overallHealth === 'Optimal'
                      ? 'text-emerald-300'
                      : inspectedEntry.analysis.overallHealth === 'Warning'
                      ? 'text-amber-300'
                      : 'text-rose-300 font-semibold'
                  }
                >
                  {inspectedEntry.analysis.overallHealth}
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[#251E58] bg-[#09061A]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#110C2E] text-[#9E97C8]">
                    <tr>
                      <th className="px-2.5 py-2 font-medium">TG Segment</th>
                      <th className="px-2.5 py-2 font-medium text-right">Length</th>
                      <th className="px-2.5 py-2 font-medium text-right">In / Out dBm</th>
                      <th className="px-2.5 py-2 font-medium text-right">Loss</th>
                      <th className="px-2.5 py-2 font-medium text-right">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1646] font-mono tabular-nums">
                    {inspectedEntry.analysis.tjBoxes.map((tj, idx) => {
                      const fromNode = idx === 0 ? 'OLT SFP' : `TG${idx}`;
                      const toNode = `TG${idx + 1}`;
                      const stateColor =
                        tj.status === 'OK'
                          ? 'text-emerald-300'
                          : tj.status === 'High Power'
                          ? 'text-amber-300'
                          : 'text-rose-300 font-semibold';
                      return (
                        <tr key={tj.id} className="hover:bg-white/[0.02]">
                          <td className="px-2.5 py-2 text-white">
                            {fromNode} → {toNode}
                          </td>
                          <td className="px-2.5 py-2 text-right text-[#9E97C8]">
                            {tj.distanceMeters.toLocaleString()} m
                          </td>
                          <td className="px-2.5 py-2 text-right text-slate-200">
                            {tj.inPowerDbm.toFixed(1)} → {tj.outPowerDbm.toFixed(1)}
                          </td>
                          <td className={`px-2.5 py-2 text-right ${stateColor}`}>
                            -{tj.lossDb.toFixed(2)} dB
                          </td>
                          <td className={`px-2.5 py-2 text-right ${stateColor}`}>{tj.status}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : inspectedUplinkSummary ? (
            <div className="flex-1 flex flex-col gap-2">
              <div className="text-xs font-mono text-[#9E97C8] flex flex-wrap items-center gap-2 pb-1 border-b border-[#251E58] tabular-nums">
                <span className="text-white font-semibold">
                  Uplink {inspectedUplinkSummary.port.label} ({inspectedUplinkSummary.peerName})
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {inspectedUplinkSummary.lengthMeters > 0
                    ? `${inspectedUplinkSummary.lengthMeters}m`
                    : 'Length Not Set'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Ping:{' '}
                  {inspectedUplinkSummary.pingMs !== null
                    ? `${inspectedUplinkSummary.pingMs}ms`
                    : inspectedUplinkSummary.pingStatus}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  ↓{inspectedUplinkSummary.downloadMbps.toFixed(1)}M / ↑{inspectedUplinkSummary.uploadMbps.toFixed(1)}M
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    inspectedUplinkSummary.overallHealth === 'Optimal'
                      ? 'text-emerald-300'
                      : inspectedUplinkSummary.overallHealth === 'Warning'
                      ? 'text-amber-300'
                      : 'text-rose-300 font-semibold'
                  }
                >
                  {inspectedUplinkSummary.overallHealth}
                </span>
              </div>

              {inspectedUplinkSummary.faultLocalization.hasFault && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    inspectedUplinkSummary.faultLocalization.severity === 'critical'
                      ? 'bg-rose-500/15 border-rose-500/45 text-rose-100'
                      : 'bg-amber-500/15 border-amber-500/45 text-amber-100'
                  }`}
                >
                  <div className="font-semibold flex flex-wrap items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                    <span>{inspectedUplinkSummary.faultLocalization.title}</span>
                    {inspectedUplinkSummary.faultLocalization.estimatedFaultMeter !== null && (
                      <span className="font-mono text-[11px] underline">
                        ~{inspectedUplinkSummary.faultLocalization.estimatedFaultMeter}m from Company (OLT থেকে ~{inspectedUplinkSummary.faultLocalization.distanceFromOltM}m)
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    {inspectedUplinkSummary.faultLocalization.detail}
                  </p>
                </div>
              )}

              {inspectedUplinkSummary.tgBoxes.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-[#251E58] bg-[#09061A]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#110C2E] text-[#9E97C8]">
                      <tr>
                        <th className="px-2.5 py-2 font-medium">Uplink TG Segment</th>
                        <th className="px-2.5 py-2 font-medium text-right">Length</th>
                        <th className="px-2.5 py-2 font-medium text-right">In / Out dBm</th>
                        <th className="px-2.5 py-2 font-medium text-right">Loss</th>
                        <th className="px-2.5 py-2 font-medium text-right">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1646] font-mono tabular-nums">
                      {inspectedUplinkSummary.tgBoxes.map((tj, idx) => {
                        const fromNode =
                          idx === 0
                            ? inspectedUplinkSummary.peerName.length > 16
                              ? 'Company SFP'
                              : inspectedUplinkSummary.peerName
                            : `TG${idx}`;
                        const toNode = tj.name;
                        const stateColor =
                          tj.status === 'OK'
                            ? 'text-emerald-300'
                            : tj.status === 'High Power'
                            ? 'text-amber-300'
                            : 'text-rose-300 font-semibold';
                        return (
                          <tr key={tj.id} className="hover:bg-white/[0.02]">
                            <td className="px-2.5 py-2 text-white">
                              {fromNode} → {toNode}
                            </td>
                            <td className="px-2.5 py-2 text-right text-[#9E97C8]">
                              {tj.distanceMeters.toLocaleString()} m
                            </td>
                            <td className="px-2.5 py-2 text-right text-slate-200">
                              {tj.inPowerDbm.toFixed(1)} → {tj.outPowerDbm.toFixed(1)}
                            </td>
                            <td className={`px-2.5 py-2 text-right ${stateColor}`}>
                              -{tj.lossDb.toFixed(2)} dB
                            </td>
                            <td className={`px-2.5 py-2 text-right ${stateColor}`}>{tj.status}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-[#8B83B8] py-6">
                  <span>এই আপলিংক পোর্টটি বর্তমানে Standby অবস্থায় আছে।</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => openUplinkEditor(inspectedUplinkSummary)}
                      className="px-3 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
                    >
                      Configure Length &amp; TG-to-TG Hops
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-[#8B83B8] py-6">
              কোনো ডেটা পাওয়া যায়নি।
            </div>
          )}
        </div>

        {/* Right: All Fiber SFP Ports Matrix */}
        <div className="xl:col-span-7 rounded-xl bg-[#140E38] border border-[#2C2366] p-4 flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              All SFP Modules &amp; Fiber Trunk Matrix
            </h3>
            <p className="text-xs text-[#9E97C8]">
              যেকোনো SFP রো-তে ক্লিক করে উপরের ডিজিটাল ডিসপ্লে ও লাইভ গ্রাফ পরিবর্তন করুন
            </p>
          </div>

          <div className="flex-1 overflow-x-auto rounded-lg border border-[#251E58] bg-[#09061A]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#110C2E] text-[#9E97C8]">
                <tr>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">SFP / PON Port</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Status &amp; Temp</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Bandwidth (Total / ↓DL / ↑UL)</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Ping / Loss</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Tx → রোডে বের (Road Out)</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">রিসিভ (OLT Rx / ONU Rx)</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Length (Trunk / Max / Avg)</th>
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">LOS / TG-TG</th>
                  {onOpenOpticalHealthDiagnostic && (
                    <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">DOM</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D1646] font-mono tabular-nums">
                {sfpSummaries.map((s) => {
                  const isSelected = selectedPortId === s.port.id;
                  const rm = s.roadMetrics;
                  return (
                    <tr
                      key={s.port.id}
                      onClick={() => setSelectedPortId(s.port.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-cyan-500/15'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-white">{s.port.id}</div>
                        <div className="text-[11px] font-sans text-[#9E97C8]">
                          {s.port.slotPort} · {s.port.speed}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div
                          className={
                            s.port.status === 'Up'
                              ? 'text-emerald-300 font-semibold'
                              : 'text-rose-300 font-semibold'
                          }
                        >
                          {s.port.status === 'Up' ? '● Up' : `✖ ${s.port.status}`}
                        </div>
                        <div className="text-[10.5px] text-[#8B83B8]">
                          {s.port.temperatureC !== null ? `${s.port.temperatureC.toFixed(1)}°C` : '--'}
                          {s.port.biasMa !== null ? ` · ${s.port.biasMa.toFixed(1)}mA` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="text-cyan-300 font-semibold">
                          {s.totalMbps.toFixed(1)} M ({s.utilizationPct}%)
                        </div>
                        <div className="text-[10.5px]">
                          <span className="text-emerald-300">↓{s.downloadMbps.toFixed(1)}</span>
                          {' / '}
                          <span className="text-amber-300">↑{s.uploadMbps.toFixed(1)}M</span>
                        </div>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right whitespace-nowrap ${
                          s.avgPingMs === null
                            ? 'text-rose-300 font-semibold'
                            : s.avgPingMs > 18 || s.avgPacketLossPct > 1
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        <div>{s.avgPingMs !== null ? `${s.avgPingMs} ms` : 'Timeout'}</div>
                        <div className="text-[10.5px] text-[#8B83B8]">Loss {s.avgPacketLossPct}%</div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="text-cyan-300 font-semibold">
                          {rm.roadExitDbm !== null
                            ? `${rm.roadExitDbm > 0 ? '+' : ''}${rm.roadExitDbm.toFixed(2)} dBm`
                            : '--'}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8]">
                          Tx {rm.sfpTxDbm !== null ? `${rm.sfpTxDbm > 0 ? '+' : ''}${rm.sfpTxDbm.toFixed(2)}` : '--'}
                          {rm.roadFirstTjDbm !== null ? ` · TJ1 ${rm.roadFirstTjDbm.toFixed(1)}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="text-emerald-300 font-semibold">
                          {rm.oltRxDbm !== null ? `${rm.oltRxDbm.toFixed(2)} dBm` : '--'}
                        </div>
                        <div className="text-[10.5px] text-[#9E97C8]">
                          {s.port.group === 'PON'
                            ? `ONU ${s.avgOnuRxDbm !== null ? s.avgOnuRxDbm.toFixed(1) : '--'} / ${
                                s.worstOnuRxDbm !== null ? s.worstOnuRxDbm.toFixed(1) : '--'
                              }`
                            : rm.roadBudgetLossDb !== null
                            ? `Loss -${rm.roadBudgetLossDb.toFixed(2)} dB`
                            : '--'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap text-slate-200">
                        <div>
                          {s.maxLengthM > 0 ? `${s.maxLengthM.toLocaleString()} m` : '--'}
                        </div>
                        <div className="text-[10.5px] text-[#8B83B8]">
                          {s.trunkLengthM > 0 ? `Trunk ${s.trunkLengthM}m` : 'Trunk --'}
                          {s.avgLengthM > 0 && s.port.group === 'PON' ? ` · Avg ${s.avgLengthM}m` : ''}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right whitespace-nowrap ${
                          s.losCount > 0 || s.faultSpanCount > 0 || s.maxSingleTjLossDb > 1.5
                            ? 'text-rose-300 font-semibold'
                            : 'text-emerald-300'
                        }`}
                      >
                        {s.losCount > 0 ? `${s.losCount} LOS · ` : ''}
                        {s.totalTjHops > 0 ? `-${s.maxSingleTjLossDb.toFixed(2)} dB` : '--'}
                      </td>
                      {onOpenOpticalHealthDiagnostic && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenOpticalHealthDiagnostic(s.port.id);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#18224D] hover:bg-[#233270] text-cyan-200 border border-cyan-500/40 text-[11px] font-semibold cursor-pointer"
                          >
                            <Activity className="w-3 h-3" />
                            <span>DOM</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {expandedPortId &&
        (() => {
          const targetPort = ports.find((p) => p.id === expandedPortId);
          if (!targetPort) return null;
          return (
            <SfpInventoryModal
              port={targetPort}
              systemInfo={systemInfo}
              portOnus={onus.filter((o) => o.ponPortId === targetPort.id)}
              rx30mSeries={rx30mSeriesByPortId[targetPort.id] ?? []}
              thresholds={thresholds}
              isLive={livePolling && !streamPaused}
              onClose={() => setExpandedPortId(null)}
              onOpenPortInsights={onOpenPortInsights}
            />
          );
        })()}

      {diagnosticsPortId &&
        (() => {
          const targetPort = ports.find((p) => p.id === diagnosticsPortId);
          if (!targetPort) return null;
          return (
            <SfpDiagnosticsModal
              port={targetPort}
              systemInfo={systemInfo}
              ponHistory={ponHistory}
              isLive={livePolling && !streamPaused}
              onClose={() => setDiagnosticsPortId(null)}
            />
          );
        })()}
    </div>
  );
};
