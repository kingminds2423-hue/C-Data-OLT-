import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Gauge,
  Network,
  Radio,
  RefreshCw,
  Ruler,
  Thermometer,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OltPort, PonBandwidthSample } from '../types/olt';
import {
  analyzeUplinkPort,
  buildDefaultUplinkTgHops,
  isUplinkPort,
  loadUplinkConfigs,
  saveUplinkConfig,
  UplinkCustomConfig,
  UplinkProbeState,
} from '../utils/uplinkTelemetry';

interface PingSampleRecord {
  seq: number;
  latencyMs: number | null;
  ok: boolean;
  timestamp: string;
}

interface UplinkApiInsightsResponse {
  ok: boolean;
  fetchedAt: string;
  source: 'live-olt-cgi' | 'live-olt-snmp' | 'workspace-cache' | 'probe-only';
  oltOrigin: string;
  oltApiNote: string;
  reachable: boolean;
  pingDiagnostics: {
    target: string;
    reachable: boolean;
    samples: PingSampleRecord[];
    minMs: number | null;
    avgMs: number | null;
    maxMs: number | null;
    jitterMs: number | null;
    packetLossPct: number;
    probeNote: string;
  };
  uplinkPorts: Array<Partial<OltPort> & { id: string }>;
}

interface PortInsightsModalProps {
  ports: OltPort[];
  ponHistory: PonBandwidthSample[];
  oltPortalUrl: string;
  initialPortId?: string | null;
  autoSyncIntervalSec?: number;
  onClose: () => void;
  onUpdatePort?: (portId: string, patch: Partial<OltPort>) => void;
  onSyncPorts?: (updates: Array<Partial<OltPort> & { id: string }>) => void;
  readOnly?: boolean;
}

function formatClock(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(
    2,
    '0'
  )}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export const PortInsightsModal: React.FC<PortInsightsModalProps> = React.memo(({
  ports,
  ponHistory,
  oltPortalUrl,
  initialPortId,
  autoSyncIntervalSec = 30,
  onClose,
  onUpdatePort,
  onSyncPorts,
  readOnly = false,
}) => {
  const baseUplinkPorts = useMemo(
    () =>
      ports.filter((p) => isUplinkPort(p)).sort((a, b) => {
        const rank = (p: OltPort) =>
          p.group === 'XGE' ? 0 : p.group === 'GE_SFP' ? 1 : 2;
        const r = rank(a) - rank(b);
        if (r !== 0) return r;
        return a.id.localeCompare(b.id);
      }),
    [ports]
  );

  const [selectedPortId, setSelectedPortId] = useState<string>(() => {
    if (initialPortId && baseUplinkPorts.some((p) => p.id === initialPortId)) {
      return initialPortId;
    }
    const activeFiber = baseUplinkPorts.find(
      (p) => (p.group === 'XGE' || p.group === 'GE_SFP') && p.status === 'Up'
    );
    const activeAny = baseUplinkPorts.find((p) => p.status === 'Up');
    return activeFiber?.id || activeAny?.id || baseUplinkPorts[0]?.id || '';
  });

  const [apiLoading, setApiLoading] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiPayload, setApiPayload] = useState<UplinkApiInsightsResponse | null>(null);
  const [pingTargetInput, setPingTargetInput] = useState<string>('');
  const [autoSync, setAutoSync] = useState<boolean>(true);
  const [livePolledSeries, setLivePolledSeries] = useState<
    Record<string, Array<{ time: string; downMbps: number; upMbps: number; totalMbps: number }>>
  >({});

  // Inline Main Company -> OLT Length / Company TX / TG editor
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [draftLengthM, setDraftLengthM] = useState<string>('');
  const [draftCompanyTx, setDraftCompanyTx] = useState<string>('');
  const [draftPeerName, setDraftPeerName] = useState<string>('');

  // Sync initialPortId changes if reopened on a different port
  useEffect(() => {
    if (initialPortId && baseUplinkPorts.some((p) => p.id === initialPortId)) {
      setSelectedPortId(initialPortId);
    }
  }, [initialPortId, baseUplinkPorts]);

  const [customConfigs, setCustomConfigs] = useState<Record<string, UplinkCustomConfig>>(() =>
    loadUplinkConfigs()
  );

  useEffect(() => {
    const refresh = () => setCustomConfigs(loadUplinkConfigs());
    window.addEventListener('olt-uplink-config-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('olt-uplink-config-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const fetchOltUplinkInsights = useCallback(
    async (overridePingTarget?: string) => {
      setApiLoading(true);
      setApiError(null);
      try {
        const params = new URLSearchParams();
        if (oltPortalUrl.trim()) params.set('url', oltPortalUrl.trim());
        const target = (
          overridePingTarget !== undefined ? overridePingTarget : pingTargetInput
        ).trim();
        if (target && target !== 'Core Gateway') {
          params.set('pingTarget', target);
        }
        const resp = await fetch(`/api/olt/uplink-insights?${params.toString()}`);
        const json = (await resp.json()) as UplinkApiInsightsResponse & { error?: string };
        if (!resp.ok || !json.ok) {
          setApiError(json.error || 'Failed to pull uplink insights from OLT API.');
          return;
        }
        setApiPayload(json);

        if (
          onSyncPorts &&
          Array.isArray(json.uplinkPorts) &&
          json.uplinkPorts.length > 0 &&
          (json.source === 'live-olt-cgi' || json.source === 'live-olt-snmp')
        ) {
          onSyncPorts(json.uplinkPorts);
        }

        // Merge any fresh OLT port counters into modal live throughput series
        const clock = formatClock(new Date());
        const sourceList =
          json.uplinkPorts && json.uplinkPorts.length > 0
            ? json.uplinkPorts
            : baseUplinkPorts;
        setLivePolledSeries((prev) => {
          const next = { ...prev };
          for (const item of sourceList) {
            if (!item.id) continue;
            const localMatch = baseUplinkPorts.find((p) => p.id === item.id);
            const status = item.status ?? localMatch?.status ?? 'Down';
            const isUp = status === 'Up';
            const down = isUp ? Number((item.rxMbps ?? localMatch?.rxMbps ?? 0).toFixed(1)) : 0;
            const up = isUp ? Number((item.txMbps ?? localMatch?.txMbps ?? 0).toFixed(1)) : 0;
            const total = Number((down + up).toFixed(1));
            const existing = next[item.id] || [];
            next[item.id] = [
              ...existing.slice(-29),
              { time: clock, downMbps: down, upMbps: up, totalMbps: total },
            ];
          }
          return next;
        });
      } catch {
        setApiError('Unable to reach OLT Insights API endpoint.');
      } finally {
        setApiLoading(false);
      }
    },
    [oltPortalUrl, pingTargetInput, baseUplinkPorts, onSyncPorts]
  );

  useEffect(() => {
    void fetchOltUplinkInsights();
  }, [fetchOltUplinkInsights]);

  useEffect(() => {
    if (!autoSync) return;
    const ms = Math.max(15, Math.min(120, autoSyncIntervalSec || 30)) * 1000;
    const id = setInterval(() => {
      void fetchOltUplinkInsights();
    }, ms);
    return () => clearInterval(id);
  }, [autoSync, autoSyncIntervalSec, fetchOltUplinkInsights]);

  // Merge OLT API response ports over local state ports
  const mergedUplinkPorts = useMemo<OltPort[]>(() => {
    const apiMap = new Map<string, Partial<OltPort>>();
    if (apiPayload?.uplinkPorts) {
      for (const up of apiPayload.uplinkPorts) {
        if (up.id) apiMap.set(String(up.id).trim().toUpperCase(), up);
        if (up.label) apiMap.set(String(up.label).trim().toUpperCase(), up);
        if (up.slotPort) apiMap.set(String(up.slotPort).trim().toUpperCase(), up);
      }
    }
    return baseUplinkPorts.map((localPort) => {
      const remote =
        apiMap.get(localPort.id.toUpperCase()) ||
        apiMap.get(localPort.label.toUpperCase()) ||
        apiMap.get(localPort.slotPort.toUpperCase());
      if (!remote) return localPort;
      return {
        ...localPort,
        status: (remote.status as OltPort['status']) || localPort.status,
        speed: remote.speed || localPort.speed,
        description: remote.description || localPort.description,
        txPowerDbm:
          remote.txPowerDbm !== undefined && remote.txPowerDbm !== null
            ? remote.txPowerDbm
            : localPort.txPowerDbm,
        rxPowerDbm:
          remote.rxPowerDbm !== undefined && remote.rxPowerDbm !== null
            ? remote.rxPowerDbm
            : localPort.rxPowerDbm,
        temperatureC:
          remote.temperatureC !== undefined && remote.temperatureC !== null
            ? remote.temperatureC
            : localPort.temperatureC,
        voltageV:
          remote.voltageV !== undefined && remote.voltageV !== null
            ? remote.voltageV
            : localPort.voltageV,
        biasMa:
          remote.biasMa !== undefined && remote.biasMa !== null
            ? remote.biasMa
            : localPort.biasMa,
        measuredCableLengthMeters:
          typeof remote.measuredCableLengthMeters === 'number' &&
          Number.isFinite(remote.measuredCableLengthMeters) &&
          remote.measuredCableLengthMeters > 0
            ? remote.measuredCableLengthMeters
            : localPort.measuredCableLengthMeters,
        rxMbps:
          typeof remote.rxMbps === 'number'
            ? remote.rxMbps
            : localPort.rxMbps,
        txMbps:
          typeof remote.txMbps === 'number'
            ? remote.txMbps
            : localPort.txMbps,
        packetsRx:
          typeof remote.packetsRx === 'number' ? remote.packetsRx : localPort.packetsRx,
        packetsTx:
          typeof remote.packetsTx === 'number' ? remote.packetsTx : localPort.packetsTx,
        crcErrors:
          typeof remote.crcErrors === 'number' ? remote.crcErrors : localPort.crcErrors,
        dropErrors:
          typeof remote.dropErrors === 'number' ? remote.dropErrors : localPort.dropErrors,
      };
    });
  }, [baseUplinkPorts, apiPayload]);

  const probeState: UplinkProbeState | null = useMemo(() => {
    if (!apiPayload) return null;
    return {
      reachable: apiPayload.pingDiagnostics.reachable,
      latencyMs: apiPayload.pingDiagnostics.avgMs,
      minMs: apiPayload.pingDiagnostics.minMs,
      maxMs: apiPayload.pingDiagnostics.maxMs,
      jitterMs: apiPayload.pingDiagnostics.jitterMs,
      packetLossPct: apiPayload.pingDiagnostics.packetLossPct,
      checkedAt: apiPayload.fetchedAt,
    };
  }, [apiPayload]);

  const uplinkSummaries = useMemo(
    () =>
      mergedUplinkPorts.map((p) =>
        analyzeUplinkPort(p, probeState, customConfigs[p.id])
      ),
    [mergedUplinkPorts, probeState, customConfigs]
  );

  const activeSummary = useMemo(
    () =>
      uplinkSummaries.find((u) => u.port.id === selectedPortId) ||
      uplinkSummaries[0] ||
      null,
    [uplinkSummaries, selectedPortId]
  );

  // Build Throughput Trends chart series for the selected GE/XGE port
  const throughputSeries = useMemo(() => {
    if (!activeSummary) return [];
    const { port } = activeSummary;
    const isUp = port.status === 'Up';

    const histPoints = ponHistory.slice(-24).map((sample) => {
      const sfpPt = sample.perSfp?.[port.id];
      const down = !isUp
        ? 0
        : sfpPt?.downMbps !== undefined
        ? Number(sfpPt.downMbps.toFixed(1))
        : activeSummary.downloadMbps;
      const up = !isUp
        ? 0
        : sfpPt?.upMbps !== undefined
        ? Number(sfpPt.upMbps.toFixed(1))
        : activeSummary.uploadMbps;
      return {
        time: sample.time,
        downMbps: down,
        upMbps: up,
        totalMbps: Number((down + up).toFixed(1)),
      };
    });

    const extra = livePolledSeries[port.id] || [];
    const merged = [...histPoints, ...extra].slice(-30);
    if (merged.length === 0) {
      return [
        {
          time: formatClock(new Date()),
          downMbps: activeSummary.downloadMbps,
          upMbps: activeSummary.uploadMbps,
          totalMbps: activeSummary.totalMbps,
        },
      ];
    }
    return merged;
  }, [activeSummary, ponHistory, livePolledSeries]);

  const throughputStats = useMemo(() => {
    if (throughputSeries.length === 0) {
      return { peakTotal: 0, avgTotal: 0, peakDown: 0, peakUp: 0 };
    }
    const peakTotal = Math.max(...throughputSeries.map((pt) => pt.totalMbps));
    const avgTotal =
      throughputSeries.reduce((s, pt) => s + pt.totalMbps, 0) / throughputSeries.length;
    const peakDown = Math.max(...throughputSeries.map((pt) => pt.downMbps));
    const peakUp = Math.max(...throughputSeries.map((pt) => pt.upMbps));
    return {
      peakTotal: Number(peakTotal.toFixed(1)),
      avgTotal: Number(avgTotal.toFixed(1)),
      peakDown: Number(peakDown.toFixed(1)),
      peakUp: Number(peakUp.toFixed(1)),
    };
  }, [throughputSeries]);

  // Optical Power bar positioning (-32 dBm to +6 dBm range)
  const opticalPositionPct = (dbm: number | null) => {
    if (dbm === null || !Number.isFinite(dbm)) return 0;
    const clamped = Math.max(-32, Math.min(6, dbm));
    return Math.round(((clamped + 32) / 38) * 100);
  };

  const pingChartData = useMemo(() => {
    const samples = apiPayload?.pingDiagnostics?.samples || [];
    if (samples.length > 0) {
      return samples.map((s) => ({
        seq: `#${s.seq}`,
        latencyMs: s.ok && s.latencyMs !== null ? s.latencyMs : 0,
        ok: s.ok,
      }));
    }
    if (activeSummary?.pingMs !== null && activeSummary?.pingMs !== undefined) {
      return [
        {
          seq: '#1',
          latencyMs: activeSummary.pingMs,
          ok: Boolean(activeSummary.isUp),
        },
      ];
    }
    return [];
  }, [apiPayload, activeSummary]);

  const opticalStatusInfo = useMemo(() => {
    if (!activeSummary) {
      return { label: 'N/A', tone: 'text-slate-400', badge: 'bg-slate-700/40 text-slate-300 border-slate-600/40' };
    }
    if (!activeSummary.isFiber) {
      return { label: 'Copper UTP (Electrical)', tone: 'text-cyan-300', badge: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35' };
    }
    if (!activeSummary.isUp) {
      return { label: 'No Optical Signal / Down', tone: 'text-slate-300', badge: 'bg-slate-700/40 text-slate-300 border-slate-600/40' };
    }
    if (activeSummary.rxPowerDbm === null) {
      return { label: 'Link Up (DOM N/A)', tone: 'text-cyan-300', badge: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35' };
    }
    if (activeSummary.rxPowerDbm < -27) {
      return { label: 'Critical Low RX (LOS Risk)', tone: 'text-rose-300', badge: 'bg-rose-500/20 text-rose-200 border-rose-400/45' };
    }
    if (activeSummary.rxPowerDbm < -22 || (activeSummary.temperatureC ?? 0) >= 65) {
      return { label: 'Warning Margin / Warm', tone: 'text-amber-300', badge: 'bg-amber-500/20 text-amber-200 border-amber-400/45' };
    }
    return { label: 'Optimal Optical Power', tone: 'text-emerald-300', badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45' };
  }, [activeSummary]);

  if (!activeSummary) return null;

  const { port } = activeSummary;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Port Insights Modal"
    >
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[#140E38] border border-cyan-500/40 shadow-2xl flex flex-col">
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 bg-[#140E38]/95 backdrop-blur border-b border-[#2C2366] px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
                <Network className="w-5 h-5 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-semibold text-white tracking-tight">
                    Port Insights — {port.label} ({port.slotPort})
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                      activeSummary.isUp
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                        : 'bg-slate-700/40 text-slate-300 border-slate-600/40'
                    }`}
                  >
                    {port.status.toUpperCase()} · {port.speed}
                  </span>
                  {apiPayload && (
                    <span className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                      OLT API:{' '}
                      {apiPayload.source === 'live-olt-cgi'
                        ? 'Live CGI'
                        : apiPayload.source === 'live-olt-snmp'
                        ? 'Live SNMP'
                        : 'Synced Cache'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#9E97C8] truncate mt-0.5">
                  {activeSummary.peerName} · {port.media} Uplink ·{' '}
                  {apiPayload?.oltApiNote || 'Pulling live uplink telemetry from OLT API...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAutoSync((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  autoSync
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8]'
                }`}
              >
                {autoSync ? 'Auto-Sync ON' : 'Auto-Sync OFF'}
              </button>
              <button
                type="button"
                onClick={() => void fetchOltUplinkInsights()}
                disabled={apiLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${apiLoading ? 'animate-spin' : ''}`} />
                <span>{apiLoading ? 'Pulling OLT API...' : 'Refresh OLT API'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Port Insights"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* GE / XGE Port Switcher Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {uplinkSummaries.map((u) => {
              const selected = u.port.id === port.id;
              return (
                <button
                  key={u.port.id}
                  type="button"
                  onClick={() => setSelectedPortId(u.port.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    selected
                      ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                      : u.isUp
                      ? 'bg-[#0D0926] border-emerald-500/40 text-emerald-200 hover:border-cyan-400/50'
                      : 'bg-[#0D0926] border-[#2C2366] text-[#9E97C8] hover:text-white'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      u.isUp ? 'bg-emerald-400' : 'bg-slate-500'
                    }`}
                  />
                  <span>{u.port.label}</span>
                  <span className="text-[10px] opacity-80">
                    {u.port.group === 'XGE' ? '10G' : u.isFiber ? 'SFP' : 'CU'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Content Body */}
        <div className="p-5 space-y-5">
          {apiError && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 flex items-center gap-2 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{apiError}</span>
            </div>
          )}

          {/* Fiber-Cut & Attenuation Fault Meter Localization Banner */}
          <div
            className={`rounded-xl border px-4 py-3 flex flex-wrap items-start justify-between gap-3 ${
              activeSummary.faultLocalization.severity === 'critical'
                ? 'bg-rose-500/12 border-rose-500/50 text-rose-100'
                : activeSummary.faultLocalization.severity === 'warning'
                ? 'bg-amber-500/12 border-amber-500/45 text-amber-100'
                : activeSummary.faultLocalization.severity === 'unconfigured'
                ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-100'
                : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
            }`}
          >
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {activeSummary.faultLocalization.hasFault ? (
                  <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                )}
                <span className="text-xs sm:text-sm font-semibold">
                  {activeSummary.faultLocalization.title}
                </span>
                {activeSummary.faultLocalization.estimatedFaultMeter !== null && (
                  <span className="px-2 py-0.5 rounded bg-black/35 border border-white/15 font-mono text-[11px] font-bold">
                    Company থেকে ~{activeSummary.faultLocalization.estimatedFaultMeter}m (OLT থেকে ~{activeSummary.faultLocalization.distanceFromOltM}m)
                  </span>
                )}
              </div>
              <p className="text-xs opacity-90 leading-relaxed">
                {activeSummary.faultLocalization.detail}
              </p>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  const cfg = customConfigs[port.id];
                  setDraftLengthM(activeSummary.lengthMeters > 0 ? String(activeSummary.lengthMeters) : '');
                  setDraftCompanyTx(
                    cfg?.companyTxDbm !== undefined ? String(cfg.companyTxDbm) : ''
                  );
                  setDraftPeerName(cfg?.peerName ?? activeSummary.peerName);
                  setConfigOpen((v) => !v);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#09061A]/80 hover:bg-[#140E38] border border-cyan-400/45 text-cyan-200 cursor-pointer shrink-0"
              >
                {configOpen ? 'Close Length Setup' : 'Set Cable Length (m) & Company TX'}
              </button>
            )}
          </div>

          {!readOnly && configOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (readOnly) return;
                const lenVal = Math.max(0, Math.round(Number(draftLengthM) || 0));
                const parsedTx = draftCompanyTx.trim() !== '' ? Number(draftCompanyTx) : undefined;
                const peer = draftPeerName.trim() || 'Main Company SFP';
                const existingCfg = customConfigs[port.id];
                const hops =
                  lenVal > 0
                    ? existingCfg?.tgHops && existingCfg.tgHops.length > 0
                      ? existingCfg.tgHops
                      : buildDefaultUplinkTgHops(port, lenVal, peer)
                    : undefined;
                saveUplinkConfig(port.id, {
                  ...existingCfg,
                  peerName: peer,
                  cableLengthMeters: lenVal > 0 ? lenVal : undefined,
                  companyTxDbm:
                    parsedTx !== undefined && Number.isFinite(parsedTx) ? parsedTx : undefined,
                  tgHops: lenVal > 0 ? hops : undefined,
                });
                onUpdatePort?.(port.id, {
                  measuredCableLengthMeters: lenVal > 0 ? lenVal : null,
                  description: peer,
                });
                setConfigOpen(false);
              }}
              className="rounded-xl bg-[#09061A] border border-cyan-500/45 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end"
            >
              <div>
                <label className="block text-[#9E97C8] mb-1">Main Company / Peer Name</label>
                <input
                  type="text"
                  value={draftPeerName}
                  onChange={(e) => setDraftPeerName(e.target.value)}
                  placeholder="Main Company SFP"
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 text-white"
                />
              </div>
              <div>
                <label className="block text-[#9E97C8] mb-1">Total Cable Length (meters)</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={draftLengthM}
                  onChange={(e) => setDraftLengthM(e.target.value)}
                  placeholder="e.g. 1200"
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 font-mono text-cyan-200"
                />
              </div>
              <div>
                <label className="block text-[#9E97C8] mb-1">Company SFP TX (dBm, opt.)</label>
                <input
                  type="number"
                  step="0.1"
                  min={-15}
                  max={15}
                  value={draftCompanyTx}
                  onChange={(e) => setDraftCompanyTx(e.target.value)}
                  placeholder="e.g. +2.5"
                  className="w-full rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 font-mono text-emerald-200"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                >
                  Save Length
                </button>
                <button
                  type="button"
                  onClick={() => setConfigOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-[#140E38] border border-[#2C2366] text-[#9E97C8] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* 4-Card Top Telemetry Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1. Throughput Card */}
            <div className="rounded-xl bg-[#09061A] border border-cyan-500/35 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Throughput (↓DL / ↑UL)</span>
                <Gauge className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="font-mono tabular-nums text-xl font-bold text-cyan-300">
                {activeSummary.totalMbps.toFixed(1)}{' '}
                <span className="text-xs font-semibold text-cyan-400/80">Mbps</span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#1D1646]">
                <span className="text-emerald-300 inline-flex items-center gap-0.5">
                  <ArrowDown className="w-3 h-3" />
                  {activeSummary.downloadMbps.toFixed(1)}M
                </span>
                <span className="text-amber-300 inline-flex items-center gap-0.5">
                  <ArrowUp className="w-3 h-3" />
                  {activeSummary.uploadMbps.toFixed(1)}M
                </span>
                <span className="text-[#9E97C8]">{activeSummary.utilizationPct}%</span>
              </div>
            </div>

            {/* 2. Ping Diagnostics Card */}
            <div className="rounded-xl bg-[#09061A] border border-[#2C2366] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Ping Diagnostics</span>
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div
                className={`font-mono tabular-nums text-xl font-bold ${
                  activeSummary.pingMs === null
                    ? 'text-rose-300'
                    : activeSummary.pingMs > 20
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {activeSummary.pingMs !== null ? `${activeSummary.pingMs} ms` : 'Timeout'}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#1D1646] text-[#9E97C8]">
                <span>
                  Loss {apiPayload?.pingDiagnostics?.reachable ? apiPayload.pingDiagnostics.packetLossPct : activeSummary.packetLossPct}%
                </span>
                <span>
                  Jitter{' '}
                  {apiPayload?.pingDiagnostics?.jitterMs !== null &&
                  apiPayload?.pingDiagnostics?.jitterMs !== undefined
                    ? `${apiPayload.pingDiagnostics.jitterMs}ms`
                    : '--'}
                </span>
              </div>
            </div>

            {/* 3. Optical Power Status Card */}
            <div className="rounded-xl bg-[#09061A] border border-[#2C2366] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Optical Power (TX / RX)</span>
                <Zap className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className={`font-mono tabular-nums text-xl font-bold ${opticalStatusInfo.tone}`}>
                {activeSummary.isFiber
                  ? activeSummary.rxPowerDbm !== null
                    ? `${activeSummary.rxPowerDbm.toFixed(2)} dBm`
                    : '--'
                  : 'Copper UTP'}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#1D1646] text-[#9E97C8]">
                <span>
                  TX{' '}
                  {activeSummary.txPowerDbm !== null
                    ? `${activeSummary.txPowerDbm.toFixed(2)} dBm`
                    : '--'}
                </span>
                <span>
                  {activeSummary.temperatureC !== null
                    ? `${activeSummary.temperatureC.toFixed(1)} °C`
                    : 'Passive'}
                </span>
              </div>
            </div>

            {/* 4. Span Length & TG-to-TG Card */}
            <div className="rounded-xl bg-[#09061A] border border-[#2C2366] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9E97C8]">
                <span>Span &amp; TG-to-TG Loss</span>
                <Ruler className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="font-mono tabular-nums text-xl font-bold text-white">
                {activeSummary.lengthMeters > 0 ? `${activeSummary.lengthMeters} m` : 'Not Set'}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#1D1646] text-[#9E97C8]">
                <span className={activeSummary.faultSpanCount > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                  {activeSummary.tgBoxes.length > 0
                    ? `TG -${activeSummary.totalTgLossDb.toFixed(2)}dB`
                    : 'Standby'}
                </span>
                <span>CRC {port.crcErrors}/{port.dropErrors}</span>
              </div>
            </div>
          </div>

          {/* Middle Grid: Throughput Trends Chart + Detailed Ping Diagnostics */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Throughput Trends (7 cols) */}
            <div className="lg:col-span-7 rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-cyan-400" />
                    <span>Throughput Trends ({port.label})</span>
                  </h3>
                  <p className="text-[11px] text-[#9E97C8]">
                    Download (Ingress from Core) vs Upload (Egress to Core) Mbps
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
                  <span className="text-cyan-300">Peak {throughputStats.peakTotal}M</span>
                  <span className="text-[#9E97C8]">Avg {throughputStats.avgTotal}M</span>
                </div>
              </div>

              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={throughputSeries}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="piDownGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="piUpGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E1747" />
                    <XAxis
                      dataKey="time"
                      tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                      stroke="#2B2264"
                    />
                    <YAxis
                      tick={{ fill: '#8B83B8', fontSize: 10, fontFamily: 'monospace' }}
                      stroke="#2B2264"
                      unit=" M"
                      width={48}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0D0926',
                        borderColor: '#3B3085',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="downMbps"
                      name="Download (Mbps)"
                      stroke="#10B981"
                      strokeWidth={2}
                      fill="url(#piDownGrad)"
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="upMbps"
                      name="Upload (Mbps)"
                      stroke="#F59E0B"
                      strokeWidth={1.8}
                      fill="url(#piUpGrad)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              {/* Downstream vs Upstream Ratio Mini-Bar Breakdown */}
              <div className="pt-2 border-t border-[#1D1646] space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-emerald-300">
                    Downstream: {activeSummary.downloadMbps.toFixed(1)} Mbps ({Math.round((activeSummary.downloadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100)}%)
                  </span>
                  <span className="text-amber-300">
                    Upstream: {activeSummary.uploadMbps.toFixed(1)} Mbps ({Math.round((activeSummary.uploadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100)}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#110C2E] overflow-hidden flex border border-[#271E56]">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(96, (activeSummary.downloadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100))}%` }}
                    title={`Download Ratio: ${Math.round((activeSummary.downloadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100)}%`}
                  />
                  <div
                    className="h-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(96, (activeSummary.uploadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100))}%` }}
                    title={`Upload Ratio: ${Math.round((activeSummary.uploadMbps / Math.max(0.1, activeSummary.totalMbps)) * 100)}%`}
                  />
                </div>
              </div>
            </div>

            {/* Detailed Ping Diagnostics (5 cols) */}
            <div className="lg:col-span-5 rounded-xl bg-[#09061A] border border-[#2C2366] p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Radio className="w-4 h-4 text-emerald-400" />
                    <span>Detailed Ping Diagnostics</span>
                  </h3>
                  <span
                    className={`text-[10.5px] font-mono font-semibold ${
                      apiPayload?.pingDiagnostics?.reachable
                        ? 'text-emerald-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {apiPayload?.pingDiagnostics?.reachable ? 'Live Probe OK' : 'Baseline / Cloud Blocked'}
                  </span>
                </div>

                {/* Custom Ping Target Probe Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchOltUplinkInsights(pingTargetInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={pingTargetInput}
                    onChange={(e) => setPingTargetInput(e.target.value)}
                    placeholder={apiPayload?.pingDiagnostics?.target || 'OLT / Gateway IP (e.g. 103.158.206.1)'}
                    className="flex-1 min-w-0 rounded-lg bg-[#140E38] border border-[#342B75] px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-[#746CA6]"
                  />
                  <button
                    type="submit"
                    disabled={apiLoading}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    4x Ping
                  </button>
                </form>

                {/* Probe RTT Bar Chart */}
                <div className="h-[118px] w-full">
                  {pingChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={pingChartData} margin={{ top: 6, right: 6, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="2 3" stroke="#1E1747" vertical={false} />
                        <XAxis
                          dataKey="seq"
                          tick={{ fill: '#9E97C8', fontSize: 10, fontFamily: 'monospace' }}
                          stroke="#2B2264"
                        />
                        <YAxis
                          tick={{ fill: '#9E97C8', fontSize: 10, fontFamily: 'monospace' }}
                          stroke="#2B2264"
                          unit="ms"
                          width={46}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0D0926',
                            borderColor: '#3B3085',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                          }}
                        />
                        <ReferenceLine y={20} stroke="#F59E0B" strokeDasharray="3 3" />
                        <Bar dataKey="latencyMs" name="RTT (ms)" radius={[4, 4, 0, 0]} barSize={26}>
                          {pingChartData.map((entry, idx) => (
                            <Cell
                              key={idx}
                              fill={!entry.ok ? '#F43F5E' : entry.latencyMs > 20 ? '#F59E0B' : '#10B981'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center rounded-lg border border-dashed border-[#241C55] text-xs font-mono text-[#8B83B8] text-center px-3">
                      {apiLoading
                        ? 'Running 4x ICMP/HTTP probe...'
                        : 'Cloud server cannot directly reach this private OLT IP — enter a public Gateway IP above to test.'}
                    </div>
                  )}
                </div>
              </div>

              {/* Min / Avg / Max / Jitter Stats */}
              <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[#1D1646] text-center font-mono text-[11px] tabular-nums">
                <div className="rounded bg-[#110C2E] p-1.5">
                  <div className="text-[9.5px] text-[#8B83B8]">MIN</div>
                  <div className="text-emerald-300 font-semibold">
                    {apiPayload?.pingDiagnostics?.minMs !== null &&
                    apiPayload?.pingDiagnostics?.minMs !== undefined
                      ? `${apiPayload.pingDiagnostics.minMs}ms`
                      : activeSummary.pingMs !== null
                      ? `${activeSummary.pingMs}ms`
                      : '--'}
                  </div>
                </div>
                <div className="rounded bg-[#110C2E] p-1.5">
                  <div className="text-[9.5px] text-[#8B83B8]">AVG</div>
                  <div className="text-cyan-300 font-semibold">
                    {apiPayload?.pingDiagnostics?.avgMs !== null &&
                    apiPayload?.pingDiagnostics?.avgMs !== undefined
                      ? `${apiPayload.pingDiagnostics.avgMs}ms`
                      : activeSummary.pingMs !== null
                      ? `${activeSummary.pingMs}ms`
                      : '--'}
                  </div>
                </div>
                <div className="rounded bg-[#110C2E] p-1.5">
                  <div className="text-[9.5px] text-[#8B83B8]">MAX</div>
                  <div className="text-amber-300 font-semibold">
                    {apiPayload?.pingDiagnostics?.maxMs !== null &&
                    apiPayload?.pingDiagnostics?.maxMs !== undefined
                      ? `${apiPayload.pingDiagnostics.maxMs}ms`
                      : activeSummary.pingMs !== null
                      ? `${activeSummary.pingMs}ms`
                      : '--'}
                  </div>
                </div>
                <div className="rounded bg-[#110C2E] p-1.5">
                  <div className="text-[9.5px] text-[#8B83B8]">JITTER</div>
                  <div className="text-white font-semibold">
                    {apiPayload?.pingDiagnostics?.jitterMs !== null &&
                    apiPayload?.pingDiagnostics?.jitterMs !== undefined
                      ? `${apiPayload.pingDiagnostics.jitterMs}ms`
                      : '--'}
                  </div>
                </div>
              </div>
              <div className="text-[10.5px] text-[#9E97C8] leading-snug">
                {apiPayload?.pingDiagnostics?.probeNote || 'Running 4-sample ICMP/HTTP probe diagnostics.'}
              </div>
            </div>
          </div>

          {/* Optical Power Status + Transceiver DDM + TG-to-TG Segments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Optical Power DDM Status (5 cols) */}
            <div className="lg:col-span-5 rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span>Optical Power Status</span>
                </h3>
                <span className={`px-2 py-0.5 rounded text-[10.5px] font-mono border ${opticalStatusInfo.badge}`}>
                  {opticalStatusInfo.label}
                </span>
              </div>

              {activeSummary.isFiber ? (
                <>
                  {/* Optical Power Range Scale (-32 to +6 dBm) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#8B83B8]">
                      <span>-32 dBm (LOS)</span>
                      <span>-20 dBm</span>
                      <span>-5 dBm</span>
                      <span>+6 dBm</span>
                    </div>
                    <div className="relative h-3 rounded-full bg-gradient-to-r from-rose-500/45 via-amber-400/40 to-emerald-500/55 border border-[#2C2366]">
                      {activeSummary.rxPowerDbm !== null && (
                        <div
                          title={`RX ${activeSummary.rxPowerDbm.toFixed(2)} dBm`}
                          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-cyan-300 border-2 border-[#09061A] shadow"
                          style={{ left: `${opticalPositionPct(activeSummary.rxPowerDbm)}%` }}
                        />
                      )}
                      {activeSummary.txPowerDbm !== null && (
                        <div
                          title={`TX ${activeSummary.txPowerDbm.toFixed(2)} dBm`}
                          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-emerald-300 border-2 border-[#09061A] shadow"
                          style={{ left: `${opticalPositionPct(activeSummary.txPowerDbm)}%` }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1">
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8]">TX Power</div>
                      <div className="text-emerald-300 font-semibold mt-0.5">
                        {activeSummary.txPowerDbm !== null ? `${activeSummary.txPowerDbm.toFixed(2)} dBm` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8]">RX Power</div>
                      <div className="text-cyan-300 font-semibold mt-0.5">
                        {activeSummary.rxPowerDbm !== null ? `${activeSummary.rxPowerDbm.toFixed(2)} dBm` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8]">Budget Loss</div>
                      <div className="text-amber-300 font-semibold mt-0.5">
                        {activeSummary.opticalBudgetLossDb !== null
                          ? `-${activeSummary.opticalBudgetLossDb.toFixed(2)} dB`
                          : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8] flex items-center gap-1">
                        <Thermometer className="w-3 h-3" /> Temp
                      </div>
                      <div className="text-white font-semibold mt-0.5">
                        {activeSummary.temperatureC !== null ? `${activeSummary.temperatureC.toFixed(1)} °C` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8]">Bias Current</div>
                      <div className="text-white font-semibold mt-0.5">
                        {activeSummary.biasMa !== null ? `${activeSummary.biasMa.toFixed(1)} mA` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-2.5">
                      <div className="text-[10px] text-[#8B83B8]">Supply Volt</div>
                      <div className="text-white font-semibold mt-0.5">
                        {activeSummary.voltageV !== null ? `${activeSummary.voltageV.toFixed(2)} V` : '--'}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-lg bg-[#110C2E] border border-[#241C55] p-4 text-xs text-[#9E97C8] space-y-1.5">
                  <div className="flex items-center gap-2 text-cyan-200 font-semibold">
                    <Cpu className="w-4 h-4" />
                    <span>Electrical RJ45 / Copper Interface</span>
                  </div>
                  <p>
                    {port.label} uses Twisted-Pair Copper ({port.speed} {port.duplex}). Optical DDM sensors apply to SFP/XGE fiber slots (GE5–GE8).
                  </p>
                </div>
              )}
            </div>

            {/* TG-to-TG Trunk Span & Quick Actions (7 cols) */}
            <div className="lg:col-span-7 rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    TG-to-TG Span Breakdown &amp; Cable Length
                  </h3>
                  <p className="text-[11px] text-[#9E97C8]">
                    {activeSummary.tgPathSummary} ({activeSummary.lengthMeters} m)
                    {activeSummary.tgPowerEstimated && (
                      <span className="ml-1.5 text-amber-300/90">(Est. -3.0 dBm Ref)</span>
                    )}
                  </p>
                </div>
                {onUpdatePort && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextStatus = port.status === 'Up' ? 'Shutdown' : 'Up';
                      onUpdatePort(port.id, {
                        adminEnabled: nextStatus === 'Up',
                        status: nextStatus,
                      });
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      port.status === 'Up'
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                    }`}
                  >
                    {port.status === 'Up' ? 'Admin Up (Enabled)' : 'Enable Port'}
                  </button>
                )}
              </div>

              {activeSummary.tgBoxes.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-[#241C55] bg-[#0D0926]">
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                    <thead className="bg-[#140E38] text-[#9E97C8]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Segment</th>
                        <th className="px-3 py-2 font-medium text-right">Distance</th>
                        <th className="px-3 py-2 font-medium text-right">In → Out dBm</th>
                        <th className="px-3 py-2 font-medium text-right">Loss</th>
                        <th className="px-3 py-2 font-medium text-right">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1646]">
                      {activeSummary.tgBoxes.map((tj, idx) => {
                        const peerLabel =
                          activeSummary.peerName.length > 16 ? 'Company SFP' : activeSummary.peerName;
                        return (
                        <tr key={tj.id}>
                          <td className="px-3 py-2 text-white">
                            {idx === 0 ? peerLabel : `TG${idx}`} → {tj.name}
                          </td>
                          <td className="px-3 py-2 text-right text-[#9E97C8]">
                            {tj.distanceMeters.toLocaleString()} m
                          </td>
                          <td className="px-3 py-2 text-right text-slate-200">
                            {tj.inPowerDbm.toFixed(1)} → {tj.outPowerDbm.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-right text-cyan-300">
                            -{tj.lossDb.toFixed(2)} dB
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-semibold ${
                              tj.status === 'OK' ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {tj.status}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[#2B2264] p-5 text-center text-xs text-[#9E97C8]">
                  This uplink port is currently Standby ({port.status}). Configure cable length or enable link to trace TG-to-TG optical spans.
                </div>
              )}

              {/* All GE/XGE Comparison Strip */}
              <div className="pt-1">
                <div className="text-[11px] text-[#9E97C8] mb-1.5 font-medium">
                  All GE / XGE Uplink Ports (From OLT API)
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#241C55] bg-[#0D0926] max-h-44">
                  <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                    <thead className="bg-[#140E38] text-[#9E97C8] sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Port</th>
                        <th className="px-2.5 py-1.5">State</th>
                        <th className="px-2.5 py-1.5 text-right">↓DL / ↑UL</th>
                        <th className="px-2.5 py-1.5 text-right">Ping</th>
                        <th className="px-2.5 py-1.5 text-right">Tx / Rx dBm</th>
                        <th className="px-2.5 py-1.5 text-right">Len</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D1646]">
                      {uplinkSummaries.map((u) => (
                        <tr
                          key={u.port.id}
                          onClick={() => setSelectedPortId(u.port.id)}
                          className={`cursor-pointer transition-colors ${
                            u.port.id === port.id ? 'bg-cyan-500/20' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="px-2.5 py-1.5 text-white font-semibold">
                            {u.port.label}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                u.isUp ? 'text-emerald-300' : 'text-slate-400'
                              }`}
                            >
                              {u.isUp && <CheckCircle2 className="w-3 h-3" />}
                              {u.port.status}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            <span className="text-emerald-300">{u.downloadMbps.toFixed(1)}</span>/
                            <span className="text-amber-300">{u.uploadMbps.toFixed(1)}M</span>
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-cyan-200">
                            {u.pingMs !== null ? `${u.pingMs}ms` : 'Timeout'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-slate-200">
                            {u.isFiber
                              ? `${u.txPowerDbm !== null ? u.txPowerDbm.toFixed(1) : '--'}/${
                                  u.rxPowerDbm !== null ? u.rxPowerDbm.toFixed(1) : '--'
                                }`
                              : 'Copper'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-[#9E97C8]">
                            {u.lengthMeters > 0 ? `${u.lengthMeters}m` : '--'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
