import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Gauge,
  Network,
  Radio,
  RefreshCw,
  Ruler,
  SlidersHorizontal,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import type { UplinkChartMetricTab, UplinkTrendPoint } from './UplinkTrendChartDrawer';
const UplinkTrendChartDrawer = lazyWithRetry(() =>
  import('./UplinkTrendChartDrawer').then((m) => ({ default: m.UplinkTrendChartDrawer }))
);
import { OltPort, OnuStatus, PonBandwidthSample } from '../types/olt';
import {
  analyzeUplinkPort,
  loadUplinkConfigs,
  saveUplinkConfig,
  UplinkCustomConfig,
  UplinkProbeState,
  UplinkTelemetrySummary,
} from '../utils/uplinkTelemetry';

interface UplinkApiInsightsPayload {
  ok?: boolean;
  fetchedAt?: string;
  source?: 'live-olt-cgi' | 'live-olt-snmp' | 'workspace-cache' | 'probe-only';
  reachable?: boolean;
  pingDiagnostics?: {
    target?: string;
    reachable?: boolean;
    minMs?: number | null;
    avgMs?: number | null;
    maxMs?: number | null;
    jitterMs?: number | null;
    packetLossPct?: number;
  };
  uplinkPorts?: Array<Partial<OltPort> & { id: string }>;
}

const BAR_COLLAPSED_KEY = 'olt_uplink_sfp_bar_collapsed_v1';

type ChartMetricTab = UplinkChartMetricTab;

function formatShortClock(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
    2,
    '0'
  )}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export interface UplinkSfpBarProps {
  ports: OltPort[];
  ponHistory?: PonBandwidthSample[];
  oltPortalUrl: string;
  lang?: 'en' | 'bn';
  isDemoMode?: boolean;
  autoSyncIntervalSec?: number;
  onSyncPorts?: (updates: Array<Partial<OltPort> & { id: string }>) => void;
  onUpdatePort?: (portId: string, patch: Partial<OltPort>) => void;
  onOpenPortInsights?: (portId?: string) => void;
  onOpenSfpDisplay?: () => void;
  activeOnuCount?: number;
  offlineOnuCount?: number;
  totalOnuCount?: number;
  activeOnuFilter?: OnuStatus | 'All' | 'Active' | 'Alarm' | null;
  onQuickFilterOnus?: (filter: OnuStatus | 'All' | 'Active' | 'Alarm') => void;
  chassisHealth?: {
    temperatureC: number;
    cpuPercent: number;
    memoryPercent: number;
    powerState?: string;
    fanState?: string;
    activeAlarmCount: number;
    ponUpCount: number;
    ponTotalCount: number;
  };
  onOpenChassisHealth?: () => void;
}

export const UplinkSfpBar: React.FC<UplinkSfpBarProps> = ({
  ports,
  ponHistory = [],
  oltPortalUrl,
  lang = 'en',
  isDemoMode = false,
  autoSyncIntervalSec = 30,
  onSyncPorts,
  onUpdatePort,
  onOpenPortInsights,
  onOpenSfpDisplay,
  activeOnuCount = 0,
  offlineOnuCount = 0,
  totalOnuCount = 0,
  activeOnuFilter = null,
  onQuickFilterOnus,
  chassisHealth,
  onOpenChassisHealth,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [selectedPortId, setSelectedPortId] = useState<string>('AUTO');
  const [showTgDetails, setShowTgDetails] = useState<boolean>(false);
  const [showTrendChart, setShowTrendChart] = useState<boolean>(false);
  const [chartTab, setChartTab] = useState<ChartMetricTab>('bandwidth');
  const [autoPollEnabled, setAutoPollEnabled] = useState<boolean>(true);
  const [showLengthEditor, setShowLengthEditor] = useState<boolean>(false);
  const [lengthDraftM, setLengthDraftM] = useState<string>('');
  const [companyTxDraft, setCompanyTxDraft] = useState<string>('');
  const [peerNameDraft, setPeerNameDraft] = useState<string>('');

  const [probeState, setProbeState] = useState<UplinkProbeState | null>(null);
  const [pinging, setPinging] = useState<boolean>(false);
  const [lastApiSource, setLastApiSource] = useState<string | null>(null);
  const [liveHistoryByPort, setLiveHistoryByPort] = useState<Record<string, UplinkTrendPoint[]>>({});
  const [customConfigs, setCustomConfigs] = useState<Record<string, UplinkCustomConfig>>(() =>
    loadUplinkConfigs()
  );

  // Keep custom TG/Length configs in sync across components
  useEffect(() => {
    const refreshConfigs = () => setCustomConfigs(loadUplinkConfigs());
    window.addEventListener('storage', refreshConfigs);
    window.addEventListener('focus', refreshConfigs);
    window.addEventListener('olt-uplink-config-updated', refreshConfigs);
    return () => {
      window.removeEventListener('storage', refreshConfigs);
      window.removeEventListener('focus', refreshConfigs);
      window.removeEventListener('olt-uplink-config-updated', refreshConfigs);
    };
  }, []);

  const fiberSfpUplinks = useMemo(
    () =>
      ports.filter(
        (p) =>
          p.group === 'GE_SFP' ||
          p.group === 'XGE' ||
          (p.group === 'GE_COPPER' && p.status === 'Up')
      ),
    [ports]
  );

  const runLiveUplinkSync = useCallback(async () => {
    setPinging(true);
    try {
      const targetUrl = (oltPortalUrl || '').trim() || 'http://103.158.206.4:6560';
      const params = new URLSearchParams({ url: targetUrl });
      const activeCustomTarget = Object.values(customConfigs).find((c) => c.targetIp)?.targetIp;
      if (activeCustomTarget && activeCustomTarget !== 'Core Gateway') {
        params.set('pingTarget', activeCustomTarget);
      }
      const resp = await fetch(`/api/olt/uplink-insights?${params.toString()}`);
      const data = (await resp.json().catch(() => null)) as UplinkApiInsightsPayload | null;
      if (!data) {
        setProbeState({
          reachable: false,
          latencyMs: null,
          packetLossPct: 100,
          checkedAt: formatShortClock(new Date()),
          error: 'API unreachable',
        });
        return;
      }

      const pd = data.pingDiagnostics;
      const reachable = Boolean(pd?.reachable ?? data.reachable);
      const pingAvg =
        reachable && typeof pd?.avgMs === 'number' && pd.avgMs > 0 ? pd.avgMs : null;

      setLastApiSource(data.source || null);
      setProbeState({
        reachable,
        latencyMs: pingAvg,
        minMs: typeof pd?.minMs === 'number' ? pd.minMs : null,
        maxMs: typeof pd?.maxMs === 'number' ? pd.maxMs : null,
        jitterMs: typeof pd?.jitterMs === 'number' ? pd.jitterMs : null,
        packetLossPct: typeof pd?.packetLossPct === 'number' ? pd.packetLossPct : reachable ? 0 : 100,
        checkedAt: formatShortClock(new Date()),
      });

      if (
        onSyncPorts &&
        Array.isArray(data.uplinkPorts) &&
        data.uplinkPorts.length > 0 &&
        (data.source === 'live-olt-cgi' || data.source === 'live-olt-snmp')
      ) {
        onSyncPorts(data.uplinkPorts);
      }

      // Append live telemetry sample per uplink port for the auto-syncing graph chart
      const now = new Date();
      const nowMs = now.getTime();
      const timeLabel = formatShortClock(now);
      const remoteMap = new Map((data.uplinkPorts || []).map((u) => [u.id.toUpperCase(), u]));
      setLiveHistoryByPort((prev) => {
        const next = { ...prev };
        for (const p of fiberSfpUplinks) {
          const remote = remoteMap.get(p.id.toUpperCase());
          const status = remote?.status || p.status;
          const isUp = status === 'Up';
          const down = isUp
            ? Number((typeof remote?.rxMbps === 'number' ? remote.rxMbps : p.rxMbps || 0).toFixed(1))
            : 0;
          const up = isUp
            ? Number((typeof remote?.txMbps === 'number' ? remote.txMbps : p.txMbps || 0).toFixed(1))
            : 0;
          const rxP =
            remote?.rxPowerDbm !== undefined ? remote.rxPowerDbm : p.rxPowerDbm;
          const txP =
            remote?.txPowerDbm !== undefined ? remote.txPowerDbm : p.txPowerDbm;
          const pt: UplinkTrendPoint = {
            time: timeLabel,
            timestampMs: nowMs,
            downloadMbps: down,
            uploadMbps: up,
            totalMbps: Number((down + up).toFixed(1)),
            rxPowerDbm: typeof rxP === 'number' ? Number(rxP.toFixed(2)) : null,
            txPowerDbm: typeof txP === 'number' ? Number(txP.toFixed(2)) : null,
            pingMs: isUp ? pingAvg : null,
          };
          const existing = next[p.id] || [];
          const cutoff = nowMs - 30 * 60 * 1000;
          next[p.id] = [...existing.filter((item) => item.timestampMs >= cutoff).slice(-59), pt];
        }
        return next;
      });
    } catch {
      setProbeState({
        reachable: false,
        latencyMs: null,
        packetLossPct: 100,
        checkedAt: formatShortClock(new Date()),
        error: 'Probe unreachable',
      });
    } finally {
      setPinging(false);
    }
  }, [oltPortalUrl, customConfigs, fiberSfpUplinks, onSyncPorts]);

  useEffect(() => {
    void runLiveUplinkSync();
  }, [runLiveUplinkSync]);

  // Auto-syncing loop for Uplink SFP metrics & graph chart
  useEffect(() => {
    if (!autoPollEnabled) return;
    const intervalMs = Math.max(15, Math.min(120, autoSyncIntervalSec || 30)) * 1000;
    const id = setInterval(() => {
      void runLiveUplinkSync();
    }, intervalMs);
    return () => clearInterval(id);
  }, [autoPollEnabled, autoSyncIntervalSec, runLiveUplinkSync]);

  const summaries = useMemo<UplinkTelemetrySummary[]>(
    () =>
      fiberSfpUplinks.map((p) => analyzeUplinkPort(p, probeState, customConfigs[p.id])),
    [fiberSfpUplinks, probeState, customConfigs]
  );

  const activeSummaries = useMemo(
    () => summaries.filter((s) => s.isUp),
    [summaries]
  );

  // Resolve selected port (AUTO prioritizes active Fiber SFP/XGE CCR uplink over Copper ports)
  const resolvedSelectedSummary = useMemo<UplinkTelemetrySummary | null>(() => {
    if (selectedPortId === 'ALL') return null;
    if (selectedPortId !== 'AUTO') {
      const exact = summaries.find((s) => s.port.id === selectedPortId);
      if (exact) return exact;
    }
    const activeFiber = activeSummaries.filter((s) => s.isFiber);
    const ccrPriority = activeFiber.find((s) =>
      /(ccr|mikrotik|main|core|company)/i.test(s.peerName)
    );
    return (
      ccrPriority ||
      activeFiber[0] ||
      activeSummaries[0] ||
      summaries.find((s) => s.isFiber) ||
      summaries[0] ||
      null
    );
  }, [selectedPortId, summaries, activeSummaries]);

  // Seed quick-config drafts when changing selected port
  useEffect(() => {
    if (!resolvedSelectedSummary) return;
    const cfg = customConfigs[resolvedSelectedSummary.port.id];
    setLengthDraftM(
      resolvedSelectedSummary.lengthMeters > 0
        ? String(resolvedSelectedSummary.lengthMeters)
        : ''
    );
    setCompanyTxDraft(
      cfg?.companyTxDbm !== undefined ? String(cfg.companyTxDbm) : ''
    );
    setPeerNameDraft(cfg?.peerName || resolvedSelectedSummary.peerName || 'Main Company SFP');
  }, [resolvedSelectedSummary?.port.id, customConfigs]);

  const handleSaveQuickLength = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedSelectedSummary) return;
    const portId = resolvedSelectedSummary.port.id;
    const parsedLen = Math.max(0, Math.round(Number(lengthDraftM) || 0));
    const parsedCompanyTx =
      companyTxDraft.trim() !== '' && Number.isFinite(Number(companyTxDraft))
        ? Number(companyTxDraft)
        : undefined;
    const existing = customConfigs[portId] || {};
    const nextCfg: UplinkCustomConfig = {
      ...existing,
      peerName: peerNameDraft.trim() || 'Main Company SFP',
      cableLengthMeters: parsedLen > 0 ? parsedLen : undefined,
      tgHops: parsedLen > 0 ? existing.tgHops : undefined,
      companyTxDbm: parsedCompanyTx,
    };
    const updatedMap = saveUplinkConfig(portId, nextCfg);
    setCustomConfigs(updatedMap);
    if (onUpdatePort) {
      onUpdatePort(portId, {
        measuredCableLengthMeters: parsedLen > 0 ? parsedLen : null,
        description: peerNameDraft.trim() || resolvedSelectedSummary.port.description,
      });
    }
    setShowLengthEditor(false);
  };

  // Aggregate metrics when "ALL" mode is active
  const aggregatedMetrics = useMemo(() => {
    const source = activeSummaries.length > 0 ? activeSummaries : summaries;
    const downloadMbps = Number(
      source.reduce((sum, s) => sum + s.downloadMbps, 0).toFixed(1)
    );
    const uploadMbps = Number(
      source.reduce((sum, s) => sum + s.uploadMbps, 0).toFixed(1)
    );
    const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
    const ratedMbps = source.reduce((sum, s) => sum + s.ratedMbps, 0);
    const utilizationPct =
      ratedMbps > 0 ? Math.min(100, Number(((totalMbps / ratedMbps) * 100).toFixed(1))) : 0;

    const pingValues = source
      .map((s) => s.pingMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const pingMs =
      pingValues.length > 0
        ? Number((pingValues.reduce((a, b) => a + b, 0) / pingValues.length).toFixed(1))
        : null;
    const maxPacketLossPct = source.reduce((m, s) => Math.max(m, s.packetLossPct), 0);

    const configuredLengths = source
      .filter((s) => s.isFiber && s.lengthMeters > 0)
      .map((s) => s.lengthMeters);
    const fallbackLengths = source.filter((s) => s.lengthMeters > 0).map((s) => s.lengthMeters);
    const lengthMeters =
      configuredLengths.length > 0
        ? Math.max(...configuredLengths)
        : fallbackLengths.length > 0
        ? Math.max(...fallbackLengths)
        : 0;
    const lengthKm = Number((lengthMeters / 1000).toFixed(3));

    const txValues = source
      .map((s) => s.txPowerDbm)
      .filter((v): v is number => v !== null);
    const rxValues = source
      .map((s) => s.rxPowerDbm)
      .filter((v): v is number => v !== null);
    const txPowerDbm =
      txValues.length > 0
        ? Number((txValues.reduce((a, b) => a + b, 0) / txValues.length).toFixed(2))
        : null;
    const rxPowerDbm =
      rxValues.length > 0
        ? Number((rxValues.reduce((a, b) => a + b, 0) / rxValues.length).toFixed(2))
        : null;
    const opticalBudgetLossDb =
      txPowerDbm !== null && rxPowerDbm !== null
        ? Number(Math.max(0, txPowerDbm - rxPowerDbm).toFixed(2))
        : null;

    const totalHops = source.reduce((sum, s) => sum + s.tgBoxes.length, 0);
    const totalTgLossDb = Number(
      source.reduce((sum, s) => sum + s.totalTgLossDb, 0).toFixed(2)
    );
    const faultSpanCount = source.reduce((sum, s) => sum + s.faultSpanCount, 0);

    return {
      downloadMbps,
      uploadMbps,
      totalMbps,
      ratedMbps,
      utilizationPct,
      pingMs,
      packetLossPct: maxPacketLossPct,
      lengthMeters,
      lengthKm,
      txPowerDbm,
      rxPowerDbm,
      opticalBudgetLossDb,
      totalHops,
      totalTgLossDb,
      faultSpanCount,
      allTgBoxes: source.flatMap((s) =>
        s.tgBoxes.map((b) => ({ ...b, portLabel: s.port.label }))
      ),
    };
  }, [activeSummaries, summaries]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(BAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  if (summaries.length === 0) return null;

  const isAllMode = selectedPortId === 'ALL' || !resolvedSelectedSummary;
  const viewTotalMbps = isAllMode
    ? aggregatedMetrics.totalMbps
    : resolvedSelectedSummary.totalMbps;
  const viewRatedMbps = isAllMode
    ? aggregatedMetrics.ratedMbps
    : resolvedSelectedSummary.ratedMbps;
  const viewUtilPct = isAllMode
    ? aggregatedMetrics.utilizationPct
    : resolvedSelectedSummary.utilizationPct;
  const viewDownloadMbps = isAllMode
    ? aggregatedMetrics.downloadMbps
    : resolvedSelectedSummary.downloadMbps;
  const viewUploadMbps = isAllMode
    ? aggregatedMetrics.uploadMbps
    : resolvedSelectedSummary.uploadMbps;
  const viewPingMs = isAllMode
    ? aggregatedMetrics.pingMs
    : resolvedSelectedSummary.pingMs;
  const viewPacketLoss = isAllMode
    ? aggregatedMetrics.packetLossPct
    : resolvedSelectedSummary.packetLossPct;
  const viewPingStatus = isAllMode
    ? activeSummaries.length === 0
      ? 'Link Down'
      : viewPingMs !== null
      ? 'Reachable'
      : probeState?.reachable === false
      ? 'Cloud Unreachable'
      : 'Probing...'
    : resolvedSelectedSummary.pingStatus;
  const viewLengthMeters = isAllMode
    ? aggregatedMetrics.lengthMeters
    : resolvedSelectedSummary.lengthMeters;
  const viewLengthKm = isAllMode
    ? aggregatedMetrics.lengthKm
    : resolvedSelectedSummary.lengthKm;
  const viewTxPower = isAllMode
    ? aggregatedMetrics.txPowerDbm
    : resolvedSelectedSummary.txPowerDbm;
  const viewRxPower = isAllMode
    ? aggregatedMetrics.rxPowerDbm
    : resolvedSelectedSummary.rxPowerDbm;
  const viewOpticalLoss = isAllMode
    ? aggregatedMetrics.opticalBudgetLossDb
    : resolvedSelectedSummary.opticalBudgetLossDb;
  const viewTgHopsCount = isAllMode
    ? aggregatedMetrics.totalHops
    : resolvedSelectedSummary.tgBoxes.length;
  const viewTgLossDb = isAllMode
    ? aggregatedMetrics.totalTgLossDb
    : resolvedSelectedSummary.totalTgLossDb;
  const viewFaultSpans = isAllMode
    ? aggregatedMetrics.faultSpanCount
    : resolvedSelectedSummary.faultSpanCount;
  const viewTgPathSummary = isAllMode
    ? `${activeSummaries.length || summaries.length} Uplink Trunks`
    : resolvedSelectedSummary.tgPathSummary;

  const activeFault = !isAllMode
    ? resolvedSelectedSummary.faultLocalization
    : summaries.find((s) => s.faultLocalization.hasFault)?.faultLocalization || null;

  const inspectPortId = !isAllMode ? resolvedSelectedSummary.port.id : activeSummaries[0]?.port.id;

  // Build 15m auto-syncing chart series combining ponHistory perSfp + live Uplink API polls
  const { trendSeries15m, trendStats } = useMemo(() => {
    const latestTsMs = ponHistory[ponHistory.length - 1]?.timestampMs;
    const windowCutoffMs =
      typeof latestTsMs === 'number' && Number.isFinite(latestTsMs)
        ? latestTsMs - 15 * 60 * 1000
        : null;

    const filteredPon =
      windowCutoffMs !== null
        ? ponHistory.filter(
            (s) => typeof s.timestampMs === 'number' && s.timestampMs >= windowCutoffMs
          )
        : ponHistory.slice(-30);

    const targetPorts = isAllMode
      ? activeSummaries.length > 0
        ? activeSummaries
        : summaries
      : resolvedSelectedSummary
      ? [resolvedSelectedSummary]
      : [];

    const ponPoints: UplinkTrendPoint[] = (filteredPon.length > 0 ? filteredPon : ponHistory.slice(-30)).map(
      (sample) => {
        let down = 0;
        let up = 0;
        const rxList: number[] = [];
        const txList: number[] = [];
        for (const target of targetPorts) {
          const sfpSnap = sample.perSfp?.[target.port.id];
          if (sfpSnap && typeof sfpSnap.downMbps === 'number' && typeof sfpSnap.upMbps === 'number') {
            down += sfpSnap.downMbps;
            up += sfpSnap.upMbps;
          } else {
            down += target.downloadMbps;
            up += target.uploadMbps;
          }
          if (typeof sfpSnap?.rxPowerDbm === 'number') rxList.push(sfpSnap.rxPowerDbm);
          else if (target.rxPowerDbm !== null) rxList.push(target.rxPowerDbm);
          if (typeof sfpSnap?.txPowerDbm === 'number') txList.push(sfpSnap.txPowerDbm);
          else if (target.txPowerDbm !== null) txList.push(target.txPowerDbm);
        }
        const downloadMbps = Number(down.toFixed(1));
        const uploadMbps = Number(up.toFixed(1));
        return {
          time: sample.time,
          timestampMs: sample.timestampMs ?? 0,
          downloadMbps,
          uploadMbps,
          totalMbps: Number((downloadMbps + uploadMbps).toFixed(1)),
          rxPowerDbm:
            rxList.length > 0
              ? Number((rxList.reduce((a, b) => a + b, 0) / rxList.length).toFixed(2))
              : null,
          txPowerDbm:
            txList.length > 0
              ? Number((txList.reduce((a, b) => a + b, 0) / txList.length).toFixed(2))
              : null,
          pingMs: viewPingMs,
        };
      }
    );

    // Append real polled points from Uplink API (exact live bandwidth, power, ping)
    const primaryTargetId = targetPorts[0]?.port.id;
    const polledExtra = primaryTargetId ? liveHistoryByPort[primaryTargetId] || [] : [];
    const combined = [...ponPoints, ...polledExtra].slice(-40);

    const safePoints =
      combined.length >= 2
        ? combined
        : [
            ...combined,
            {
              time: formatShortClock(new Date()),
              timestampMs: Date.now(),
              downloadMbps: viewDownloadMbps,
              uploadMbps: viewUploadMbps,
              totalMbps: viewTotalMbps,
              rxPowerDbm: viewRxPower,
              txPowerDbm: viewTxPower,
              pingMs: viewPingMs,
            },
          ];

    const peakMbps = safePoints.reduce((m, p) => Math.max(m, p.totalMbps), 0);
    const avgMbps =
      safePoints.length > 0
        ? Number(
            (safePoints.reduce((s, p) => s + p.totalMbps, 0) / safePoints.length).toFixed(1)
          )
        : 0;
    const latestMbps = safePoints[safePoints.length - 1]?.totalMbps ?? viewTotalMbps;

    return {
      trendSeries15m: safePoints,
      trendStats: {
        peakMbps: Number(peakMbps.toFixed(1)),
        avgMbps,
        latestMbps: Number(latestMbps.toFixed(1)),
        sampleCount: safePoints.length,
      },
    };
  }, [
    ponHistory,
    liveHistoryByPort,
    isAllMode,
    activeSummaries,
    summaries,
    resolvedSelectedSummary,
    viewDownloadMbps,
    viewUploadMbps,
    viewTotalMbps,
    viewRxPower,
    viewTxPower,
    viewPingMs,
  ]);

  return (
    <section
      aria-label="OLT Uplink SFP Information Bar"
      className="lg:sticky lg:top-[56px] z-20 bg-[#090D24]/95 backdrop-blur-xl border-b border-cyan-500/35 px-3 sm:px-6 py-2.5 shadow-md"
    >
      <div className="max-w-[1440px] mx-auto space-y-2.5">
        {/* Top Bar Control & Port Selector Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-200 shrink-0">
              <Radio className="w-3.5 h-3.5 text-cyan-300" />
              <span>Main Company SFP Uplink</span>
              <span aria-hidden="true" className="text-[#59518E]">·</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {activeSummaries.length}/{summaries.length} Up
              </span>
              {lastApiSource && (
                <>
                  <span aria-hidden="true" className="text-[#59518E]">·</span>
                  <span className="font-mono text-[11px] text-[#9E97C8]">
                    {lastApiSource === 'live-olt-cgi'
                      ? 'Live OLT'
                      : lastApiSource === 'live-olt-snmp'
                      ? 'Live SNMP'
                      : isDemoMode
                      ? 'Demo Baseline'
                      : 'Synced OLT'}
                  </span>
                </>
              )}
            </div>

            {/* SFP Port Switcher */}
            <div className="flex flex-wrap items-center gap-1">
              {summaries.map((s) => {
                const isSelected = !isAllMode && resolvedSelectedSummary?.port.id === s.port.id;
                return (
                  <button
                    key={s.port.id}
                    type="button"
                    onClick={() => setSelectedPortId(s.port.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-cyan-600/35 text-white border border-cyan-400/70 font-semibold'
                        : 'bg-[#141942] hover:bg-[#1C2359] text-[#B5AFDA] border border-[#29316B]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        s.isUp ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    <span>{s.port.label}</span>
                    {s.isUp && (
                      <span className="text-[10px] text-cyan-300">
                        {s.totalMbps.toFixed(0)}M
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setSelectedPortId('ALL')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isAllMode
                    ? 'bg-violet-600/40 text-white border border-violet-400/70 font-semibold'
                    : 'bg-[#141942] hover:bg-[#1C2359] text-[#9E97C8] border border-[#29316B]'
                }`}
              >
                All Active
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {collapsed && (
              <div className="hidden lg:flex items-center gap-3 mr-2 text-[11px] font-mono tabular-nums text-[#C4BEE8]">
                <span className="text-white font-semibold">
                  BW: {viewTotalMbps.toFixed(1)}M
                </span>
                <span className="text-emerald-300">↓{viewDownloadMbps.toFixed(1)}M</span>
                <span className="text-amber-300">↑{viewUploadMbps.toFixed(1)}M</span>
                <span className={viewPingMs !== null ? 'text-cyan-300' : 'text-rose-300'}>
                  Ping {viewPingMs !== null ? `${viewPingMs}ms` : viewPingStatus}
                </span>
                <span>{viewLengthMeters > 0 ? `${viewLengthMeters}m` : 'Len --'}</span>
                <span>
                  Pwr {viewTxPower !== null ? viewTxPower.toFixed(1) : '--'}/
                  {viewRxPower !== null ? viewRxPower.toFixed(1) : '--'}dBm
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setAutoPollEnabled((v) => !v)}
              aria-pressed={autoPollEnabled}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
                autoPollEnabled
                  ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/45'
                  : 'bg-[#141942] text-[#9E97C8] border-[#2B3573]'
              }`}
              title="Auto-sync Uplink SFP metrics and graph chart"
            >
              <span>{autoPollEnabled ? 'Auto-Sync ON' : 'Auto-Sync OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => void runLiveUplinkSync()}
              disabled={pinging}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#141942] hover:bg-[#1E265C] text-cyan-200 border border-[#2B3573] cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${pinging ? 'animate-spin' : ''}`} />
              <span>{pinging ? 'Syncing...' : 'Sync Now'}</span>
            </button>

            {!isAllMode && (
              <button
                type="button"
                onClick={() => setShowLengthEditor((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
                  showLengthEditor
                    ? 'bg-violet-500/25 text-violet-200 border-violet-400/60'
                    : 'bg-[#141942] hover:bg-[#1E265C] text-[#C4BEE8] border-[#2B3573]'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3 text-violet-300" />
                <span>{lang === 'bn' ? 'দৈর্ঘ্য সেট' : 'Set Length'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowTrendChart((v) => !v)}
              aria-pressed={showTrendChart}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                showTrendChart
                  ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/60 font-semibold'
                  : 'bg-[#141942] hover:bg-[#1E265C] text-[#C4BEE8] border-[#2B3573]'
              }`}
            >
              <TrendingUp className="w-3 h-3 text-cyan-300" />
              <span>{showTrendChart ? 'Hide Graph' : 'Graph Chart'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTgDetails((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
                showTgDetails
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                  : 'bg-[#141942] hover:bg-[#1E265C] text-[#C4BEE8] border-[#2B3573]'
              }`}
            >
              <Network className="w-3 h-3" />
              <span>TG-TG &amp; Fault</span>
            </button>

            {onOpenPortInsights && (
              <button
                type="button"
                onClick={() => onOpenPortInsights(inspectPortId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-600/25 hover:bg-cyan-600/40 text-cyan-200 border border-cyan-400/45 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Activity className="w-3 h-3" />
                <span>Full Insights</span>
              </button>
            )}

            {onOpenSfpDisplay && (
              <button
                type="button"
                onClick={onOpenSfpDisplay}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#141942] hover:bg-[#1E265C] text-indigo-200 border border-[#2B3573] cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{lang === 'bn' ? 'SFP ডিসপ্লে' : 'SFP Display'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Expand Uplink SFP bar' : 'Collapse Uplink SFP bar'}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[#141942] hover:bg-[#1E265C] text-[#9E97C8] hover:text-white border border-[#2B3573] cursor-pointer"
            >
              {collapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Quick-Filter Pill Bar for Active & Offline ONUs + Blinking Live Chassis Health Badge */}
        {(onQuickFilterOnus || chassisHealth) && (
          <div
            role="group"
            aria-label={lang === 'bn' ? 'ONU কুইক ফিল্টার ও চ্যাসিস হেলথ' : 'ONU Quick Filter & Chassis Health'}
            className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E2556]"
          >
            {onQuickFilterOnus ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-semibold text-[#9E97C8] mr-1">
                  {lang === 'bn' ? 'ONU ফিল্টার:' : 'ONU Filter:'}
                </span>
                <button
                  type="button"
                  onClick={() => onQuickFilterOnus('Active')}
                  aria-pressed={activeOnuFilter === 'Active'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    activeOnuFilter === 'Active'
                      ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm shadow-emerald-500/25'
                      : 'bg-[#0F172A] hover:bg-slate-800 text-emerald-300 border-emerald-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeOnuFilter === 'Active' ? 'bg-white' : 'bg-emerald-400'
                    }`}
                  />
                  <span>{lang === 'bn' ? 'Active অনু' : 'Active ONUs'}</span>
                  <span className="tabular-nums opacity-90">({activeOnuCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => onQuickFilterOnus('Offline')}
                  aria-pressed={activeOnuFilter === 'Offline'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    activeOnuFilter === 'Offline'
                      ? 'bg-rose-600 text-white border-rose-400 shadow-sm shadow-rose-500/25'
                      : 'bg-[#0F172A] hover:bg-slate-800 text-rose-300 border-rose-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeOnuFilter === 'Offline' ? 'bg-white' : 'bg-rose-400'
                    }`}
                  />
                  <span>{lang === 'bn' ? 'Offline অনু' : 'Offline ONUs'}</span>
                  <span className="tabular-nums opacity-90">({offlineOnuCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => onQuickFilterOnus('All')}
                  aria-pressed={activeOnuFilter === 'All'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                    activeOnuFilter === 'All'
                      ? 'bg-cyan-600 text-white border-cyan-400 shadow-sm shadow-cyan-500/25'
                      : 'bg-[#0F172A] hover:bg-slate-800 text-slate-200 border-slate-700/80'
                  }`}
                >
                  <span>{lang === 'bn' ? 'সব ONU' : 'All ONUs'}</span>
                  <span className="tabular-nums opacity-90">({totalOnuCount})</span>
                </button>
              </div>
            ) : (
              <span className="font-mono text-[11px] text-[#9E97C8]">
                {lang === 'bn' ? 'লাইভ চ্যাসিস টেলিমেট্রি' : 'Live Chassis Telemetry'}
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {chassisHealth && (() => {
                const temp = chassisHealth.temperatureC;
                const pwrFault = Boolean(
                  chassisHealth.powerState && /fail|fault|error|down/i.test(chassisHealth.powerState)
                );
                const fanFault = Boolean(
                  chassisHealth.fanState && /fail|fault|stop/i.test(chassisHealth.fanState)
                );
                const isCritical =
                  chassisHealth.activeAlarmCount > 0 ||
                  temp >= 65 ||
                  pwrFault ||
                  fanFault ||
                  (chassisHealth.ponTotalCount > 0 && chassisHealth.ponUpCount === 0);
                const isWarning =
                  !isCritical &&
                  (temp >= 55 ||
                    chassisHealth.cpuPercent >= 85 ||
                    chassisHealth.memoryPercent >= 88 ||
                    (chassisHealth.ponTotalCount > 0 &&
                      chassisHealth.ponUpCount < chassisHealth.ponTotalCount));
                const toneClasses = isCritical
                  ? 'bg-rose-500/15 border-rose-400/60 text-rose-200 hover:bg-rose-500/25 shadow-[0_0_14px_rgba(244,63,94,0.22)]'
                  : isWarning
                  ? 'bg-amber-500/15 border-amber-400/60 text-amber-200 hover:bg-amber-500/25 shadow-[0_0_14px_rgba(245,158,11,0.18)]'
                  : 'bg-emerald-500/15 border-emerald-400/55 text-emerald-200 hover:bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.18)]';
                const pingDotClass = isCritical
                  ? 'bg-rose-400'
                  : isWarning
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';
                const solidDotClass = isCritical
                  ? 'bg-rose-400'
                  : isWarning
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';
                const statusLabel = isCritical
                  ? lang === 'bn'
                    ? 'চ্যাসিস অ্যালার্ট'
                    : 'CHASSIS ALERT'
                  : isWarning
                  ? lang === 'bn'
                    ? 'সতর্কতা'
                    : 'CHASSIS WARN'
                  : lang === 'bn'
                  ? 'স্বাভাবিক'
                  : 'HEALTHY';

                return (
                  <button
                    type="button"
                    role="status"
                    aria-live="polite"
                    onClick={onOpenChassisHealth}
                    title={`OLT Chassis Health: ${statusLabel} | Temp ${temp > 0 ? `${temp.toFixed(1)}°C` : 'N/A'} | CPU ${chassisHealth.cpuPercent}% | Mem ${chassisHealth.memoryPercent}% | PON ${chassisHealth.ponUpCount}/${chassisHealth.ponTotalCount} Up | Alarms ${chassisHealth.activeAlarmCount}`}
                    className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full border font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      onOpenChassisHealth ? 'cursor-pointer' : 'cursor-default'
                    } ${toneClasses}`}
                  >
                    <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-85 ${pingDotClass}`}
                      />
                      <span
                        className={`animate-pulse relative inline-flex rounded-full h-2.5 w-2.5 ${solidDotClass}`}
                      />
                    </span>
                    <span>
                      {lang === 'bn' ? 'লাইভ চ্যাসিস:' : 'LIVE CHASSIS:'} {statusLabel}
                    </span>
                    <span className="opacity-50" aria-hidden="true">·</span>
                    <span>{temp > 0 ? `${temp.toFixed(1)}°C` : '--°C'}</span>
                    <span className="hidden lg:inline opacity-50" aria-hidden="true">·</span>
                    <span className="hidden lg:inline">CPU {chassisHealth.cpuPercent}%</span>
                    <span className="hidden sm:inline opacity-50" aria-hidden="true">·</span>
                    <span className="hidden sm:inline">
                      PON {chassisHealth.ponUpCount}/{chassisHealth.ponTotalCount}
                    </span>
                    {chassisHealth.activeAlarmCount > 0 && (
                      <>
                        <span className="opacity-50" aria-hidden="true">·</span>
                        <span className="text-rose-300 font-bold">
                          {chassisHealth.activeAlarmCount} Alm
                        </span>
                      </>
                    )}
                  </button>
                );
              })()}

              {onQuickFilterOnus && (
                <span className="hidden md:inline font-mono text-[10.5px] text-[#9E97C8] tabular-nums">
                  {totalOnuCount > 0
                    ? `${Math.round((activeOnuCount / totalOnuCount) * 100)}% Active · ${offlineOnuCount} Down/LOS`
                    : '0 ONUs synced'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Inline Uplink Fiber Length & Company TX Quick Editor */}
        {!collapsed && showLengthEditor && resolvedSelectedSummary && (
          <form
            onSubmit={handleSaveQuickLength}
            className="rounded-lg bg-[#090C24] border border-violet-500/40 p-2.5 flex flex-wrap items-end gap-2.5 text-xs"
          >
            <div className="flex-1 min-w-[150px]">
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                Main Company / Peer Name
              </label>
              <input
                type="text"
                value={peerNameDraft}
                onChange={(e) => setPeerNameDraft(e.target.value)}
                placeholder="Main Company SFP"
                className="w-full rounded bg-[#141942] border border-[#2E3678] px-2.5 py-1 font-mono text-white text-xs"
              />
            </div>
            <div className="w-36">
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                Total Cable Length (m)
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={lengthDraftM}
                onChange={(e) => setLengthDraftM(e.target.value)}
                placeholder="e.g. 1200"
                className="w-full rounded bg-[#141942] border border-[#2E3678] px-2.5 py-1 font-mono text-white text-xs"
              />
            </div>
            <div className="w-36">
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                Company TX (dBm, opt)
              </label>
              <input
                type="number"
                step="0.1"
                value={companyTxDraft}
                onChange={(e) => setCompanyTxDraft(e.target.value)}
                placeholder="e.g. -2.5"
                className="w-full rounded bg-[#141942] border border-[#2E3678] px-2.5 py-1 font-mono text-white text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {resolvedSelectedSummary.estimatedOpticalLengthMeters !== null && (
                <button
                  type="button"
                  onClick={() =>
                    setLengthDraftM(String(resolvedSelectedSummary.estimatedOpticalLengthMeters))
                  }
                  title="Estimate distance from optical TX/RX power difference (0.35 dB/km after 0.55 dB connector loss)"
                  className="px-2.5 py-1.5 rounded bg-[#141942] hover:bg-[#1E265C] border border-cyan-400/45 text-cyan-200 font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Optical Est ~{resolvedSelectedSummary.estimatedOpticalLengthMeters}m
                </button>
              )}
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                Save ({resolvedSelectedSummary.port.label})
              </button>
            </div>
          </form>
        )}

        {/* Active Fault / Fiber Cut Meter Alert Banner */}
        {!collapsed && activeFault && activeFault.hasFault && (
          <div
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
              activeFault.severity === 'critical'
                ? 'bg-rose-500/12 border-rose-500/50 text-rose-100'
                : 'bg-amber-500/12 border-amber-400/50 text-amber-100'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  activeFault.severity === 'critical' ? 'text-rose-400' : 'text-amber-300'
                }`}
              />
              <div className="min-w-0">
                <div className="font-semibold flex flex-wrap items-center gap-2">
                  <span>{activeFault.title}</span>
                  {activeFault.estimatedFaultMeter !== null && (
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-black/30 text-white">
                      Company → {activeFault.estimatedFaultMeter}m · OLT থেকে ~{activeFault.distanceFromOltM}m
                    </span>
                  )}
                </div>
                <p className="text-[11px] opacity-90 mt-0.5">{activeFault.detail}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeFault.faultRangeMinM === null && !isAllMode && (
                <button
                  type="button"
                  onClick={() => setShowLengthEditor(true)}
                  className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-semibold text-[11px] cursor-pointer"
                >
                  কেবল মিটার সেট করুন
                </button>
              )}
              {onOpenPortInsights && (
                <button
                  type="button"
                  onClick={() => onOpenPortInsights(inspectPortId)}
                  className="px-2.5 py-1 rounded bg-rose-600/80 hover:bg-rose-500 text-white font-semibold text-[11px] cursor-pointer"
                >
                  বিস্তারিত ফল্ট দেখুন
                </button>
              )}
            </div>
          </div>
        )}

        {/* 7-Metric OLT Uplink SFP Horizontal Telemetry Bar */}
        {!collapsed && (
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
            {/* 1. Total Bandwidth */}
            <div className="rounded-lg bg-[#12163D] border border-[#272F6B] px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Total Bandwidth</span>
                <Gauge className="w-3 h-3 text-cyan-300" />
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                {viewTotalMbps.toFixed(1)} Mbps
              </div>
              <div className="font-mono text-[10px] text-cyan-300 tabular-nums">
                {viewUtilPct}% of {viewRatedMbps >= 1000 ? `${(viewRatedMbps / 1000).toFixed(1)}G` : `${viewRatedMbps}M`}
              </div>
            </div>

            {/* 2. Download */}
            <div className="rounded-lg bg-[#12163D] border border-[#272F6B] px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Download (RX)</span>
                <ArrowDown className="w-3 h-3 text-emerald-400" />
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                ↓ {viewDownloadMbps.toFixed(1)} Mbps
              </div>
              <div className="font-mono text-[10px] text-[#8F88BA] truncate">
                {!isAllMode ? resolvedSelectedSummary?.peerName : 'Company → OLT Ingress'}
              </div>
            </div>

            {/* 3. Upload */}
            <div className="rounded-lg bg-[#12163D] border border-[#272F6B] px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Upload (TX)</span>
                <ArrowUp className="w-3 h-3 text-amber-300" />
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-amber-300 tabular-nums">
                ↑ {viewUploadMbps.toFixed(1)} Mbps
              </div>
              <div className="font-mono text-[10px] text-[#8F88BA] truncate">
                OLT → Company Egress
              </div>
            </div>

            {/* 4. Ping */}
            <div className="rounded-lg bg-[#12163D] border border-[#272F6B] px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Ping / RTT</span>
                <Activity className="w-3 h-3 text-cyan-300" />
              </div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  viewPingMs === null
                    ? 'text-rose-400'
                    : viewPingMs > 25
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {viewPingMs !== null ? `${viewPingMs} ms` : viewPingStatus}
              </div>
              <div className="font-mono text-[10px] text-[#9E97C8] tabular-nums">
                Loss {viewPacketLoss}%{probeState?.checkedAt ? ` · ${probeState.checkedAt}` : ''}
              </div>
            </div>

            {/* 5. Length */}
            <button
              type="button"
              onClick={() => !isAllMode && setShowLengthEditor((v) => !v)}
              className="rounded-lg bg-[#12163D] border border-[#272F6B] hover:border-violet-400/55 px-3 py-2 text-left cursor-pointer transition-colors"
              title="Click to set Company-to-OLT Fiber Cable Length (meters)"
            >
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Cable Length</span>
                <Ruler className="w-3 h-3 text-violet-300" />
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-cyan-200 tabular-nums">
                {viewLengthMeters > 0 ? `${viewLengthMeters.toLocaleString()} m` : 'Not Set'}
              </div>
              <div className="font-mono text-[10px] text-[#9E97C8] tabular-nums">
                {viewLengthMeters > 0
                  ? `${viewLengthKm.toFixed(3)} km${
                      !isAllMode && resolvedSelectedSummary?.lengthSource === 'optical-estimated'
                        ? ' (Optical Est.)'
                        : !isAllMode && resolvedSelectedSummary?.lengthSource === 'olt-measured'
                        ? ' (OLT Measured)'
                        : ' Trunk Fiber'
                    }`
                  : 'Click to enter meters'}
              </div>
            </button>

            {/* 6. Power */}
            <div className="rounded-lg bg-[#12163D] border border-[#272F6B] px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Optical Power</span>
                <Zap className="w-3 h-3 text-amber-400" />
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                {viewTxPower !== null ? viewTxPower.toFixed(2) : '--'} /{' '}
                {viewRxPower !== null ? viewRxPower.toFixed(2) : '--'}{' '}
                <span className="text-[10px] font-normal text-[#9E97C8]">dBm</span>
              </div>
              <div className="font-mono text-[10px] text-[#9E97C8] tabular-nums">
                TX / RX{viewOpticalLoss !== null ? ` · Loss -${viewOpticalLoss} dB` : ''}
              </div>
            </div>

            {/* 7. TG to TG LOS & Fault Meter Info */}
            <button
              type="button"
              onClick={() => setShowTgDetails((v) => !v)}
              className={`col-span-2 sm:col-span-2 xl:col-span-1 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                viewFaultSpans > 0 || (activeFault?.hasFault && activeFault.severity === 'critical')
                  ? 'bg-rose-500/12 border-rose-500/50 hover:border-rose-400'
                  : 'bg-[#12163D] border-[#272F6B] hover:border-cyan-400/60'
              }`}
              title={viewTgPathSummary}
            >
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>TG-TG &amp; Fault Meter</span>
                {viewFaultSpans > 0 ? (
                  <AlertTriangle className="w-3 h-3 text-rose-400" />
                ) : (
                  <Network className="w-3 h-3 text-emerald-300" />
                )}
              </div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  viewFaultSpans > 0 ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {viewTgHopsCount > 0 ? `-${viewTgLossDb.toFixed(2)} dB` : 'No Hops'} ·{' '}
                <span className="text-xs">
                  {viewFaultSpans > 0 ? `${viewFaultSpans} Fault` : '0 LOS'}
                </span>
              </div>
              <div className="font-mono text-[10px] text-[#9E97C8] truncate">
                {activeFault?.estimatedFaultMeter !== null && activeFault?.estimatedFaultMeter !== undefined
                  ? `Cut @ ~${activeFault.estimatedFaultMeter}m`
                  : `${viewTgHopsCount} Hops · ${viewTgPathSummary}`}
              </div>
            </button>
          </div>
        )}

        {/* Auto-Syncing Multi-Metric Graph Chart Drawer (Lazy-Loaded) */}
        {showTrendChart && (
          <Suspense
            fallback={
              <div className="rounded-lg bg-[#090C24] border border-cyan-500/40 p-4 text-center font-mono text-xs text-cyan-200">
                Loading telemetry chart...
              </div>
            }
          >
            <UplinkTrendChartDrawer
              title={
                isAllMode
                  ? 'All Active Uplink SFPs'
                  : `${resolvedSelectedSummary?.port.label} (${resolvedSelectedSummary?.port.slotPort})`
              }
              sampleCount={trendStats.sampleCount}
              peakMbps={trendStats.peakMbps}
              avgMbps={trendStats.avgMbps}
              chartTab={chartTab}
              onChangeChartTab={setChartTab}
              onClose={() => setShowTrendChart(false)}
              trendSeries15m={trendSeries15m}
            />
          </Suspense>
        )}

        {/* Expandable Inline TG-to-TG Optical Loss & Fiber-Cut Meter Localization */}
        {!collapsed && showTgDetails && (
          <div className="rounded-lg bg-[#090C24] border border-[#252D63] p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-cyan-200">
                Company → OLT Span Loss &amp; Cut Meter Localization ({viewTgPathSummary})
              </span>
              {probeState?.checkedAt && (
                <span className="font-mono text-[10.5px] text-[#8F88BA]">
                  Last Sync: {probeState.checkedAt}
                </span>
              )}
            </div>

            {(() => {
              const hops = isAllMode
                ? aggregatedMetrics.allTgBoxes
                : (resolvedSelectedSummary?.tgBoxes || []).map((b) => ({
                    ...b,
                    portLabel: resolvedSelectedSummary?.port.label || '',
                  }));

              if (hops.length === 0) {
                return (
                  <div className="text-[11px] text-[#8F88BA] font-mono py-1 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      কোনো কেবল দৈর্ঘ্য (meter) বা TG জয়েন্ট সেট করা নেই — কত মিটারে সমস্যা তা দেখতে "দৈর্ঘ্য সেট" ক্লিক করে মোট মিটার লিখুন।
                    </span>
                    {!isAllMode && (
                      <button
                        type="button"
                        onClick={() => setShowLengthEditor(true)}
                        className="px-2.5 py-1 rounded bg-violet-600/30 hover:bg-violet-600/50 text-violet-200 border border-violet-400/40 cursor-pointer"
                      >
                        Set Meter Length
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {hops.map((hop, idx) => (
                    <div
                      key={`${hop.id}-${idx}`}
                      className={`rounded-md border px-2.5 py-2 font-mono text-[11px] tabular-nums ${
                        hop.status === 'Cut / LOS'
                          ? 'bg-rose-500/12 border-rose-500/45 text-rose-200'
                          : hop.status === 'High Loss'
                          ? 'bg-amber-500/12 border-amber-400/45 text-amber-200'
                          : 'bg-[#12163D] border-[#262E66] text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">
                          {isAllMode ? `${hop.portLabel} · ` : ''}
                          {hop.name}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            hop.status === 'Cut / LOS'
                              ? 'text-rose-300'
                              : hop.status === 'High Loss'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {hop.status}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#9E97C8] mt-0.5 flex items-center justify-between">
                        <span>
                          {hop.distanceMeters} m · In {hop.inPowerDbm.toFixed(1)} → Out {hop.outPowerDbm.toFixed(1)} dBm
                        </span>
                        <span className="text-amber-300 font-semibold">
                          -{hop.lossDb.toFixed(2)} dB
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-300/90 mt-1 font-sans">
                        {hop.noteBn}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </section>
  );
};
