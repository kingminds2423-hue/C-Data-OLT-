import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Flame,
  Gauge,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { OltPort, SfpModuleInventory } from '../types/olt';

interface DomThresholdBand {
  lowAlarm: number;
  lowWarn: number;
  highWarn: number;
  highAlarm: number;
  unit: string;
}

interface PortDomThresholds {
  temp: DomThresholdBand;
  voltage: DomThresholdBand;
  bias: DomThresholdBand;
  txPower: DomThresholdBand;
  rxPower: DomThresholdBand;
}

interface PortDomResponse {
  ok: boolean;
  fetchedAt: string;
  portId: string;
  source: 'live-olt-cgi' | 'live-olt-snmp' | 'workspace-cache' | 'probe-only';
  reachable: boolean;
  latencyMs: number | null;
  note: string;
  dom: {
    txPowerDbm: number | null;
    rxPowerDbm: number | null;
    temperatureC: number | null;
    voltageV: number | null;
    biasMa: number | null;
    crcErrors: number;
    dropErrors: number;
    packetsRx: number;
    packetsTx: number;
    status: string;
    speed: string;
    rxMbps: number;
    txMbps: number;
    sfpInventory?: Partial<SfpModuleInventory> | null;
  };
  thresholds: PortDomThresholds;
}

interface OpticalHealthDiagnosticModalProps {
  ports: OltPort[];
  initialPortId: string;
  oltPortalUrl: string;
  onClose: () => void;
  onSyncPort?: (portId: string, patch: Partial<OltPort>) => void;
}

type BandSeverity = 'ok' | 'warn' | 'alarm' | 'unreported';

function evaluateBand(value: number | null, band: DomThresholdBand): {
  severity: BandSeverity;
  label: string;
} {
  if (value === null || !Number.isFinite(value)) {
    return { severity: 'unreported', label: 'Not Reported' };
  }
  if (value < band.lowAlarm) {
    return { severity: 'alarm', label: 'Low Alarm' };
  }
  if (value > band.highAlarm) {
    return { severity: 'alarm', label: 'High Alarm' };
  }
  if (value < band.lowWarn) {
    return { severity: 'warn', label: 'Low Warning' };
  }
  if (value > band.highWarn) {
    return { severity: 'warn', label: 'High Warning' };
  }
  return { severity: 'ok', label: 'Nominal' };
}

function getDefaultThresholds(portId: string): PortDomThresholds {
  const isPon = /^PON/i.test(portId);
  const isXge = /^XGE/i.test(portId);
  return {
    temp: { lowAlarm: -5, lowWarn: 0, highWarn: 55, highAlarm: 65, unit: '°C' },
    voltage: { lowAlarm: 3.0, lowWarn: 3.14, highWarn: 3.47, highAlarm: 3.6, unit: 'V' },
    bias: {
      lowAlarm: 2,
      lowWarn: 6,
      highWarn: isXge ? 55 : 45,
      highAlarm: isXge ? 75 : 65,
      unit: 'mA',
    },
    txPower: isPon
      ? { lowAlarm: 0.5, lowWarn: 2.0, highWarn: 7.5, highAlarm: 9.0, unit: 'dBm' }
      : { lowAlarm: -9.5, lowWarn: -7.5, highWarn: 1.0, highAlarm: 3.0, unit: 'dBm' },
    rxPower: isPon
      ? { lowAlarm: -30.0, lowWarn: -27.0, highWarn: -6.0, highAlarm: -3.0, unit: 'dBm' }
      : { lowAlarm: -24.0, lowWarn: -20.0, highWarn: -1.0, highAlarm: 0.0, unit: 'dBm' },
  };
}

function severityClasses(sev: BandSeverity): {
  text: string;
  bar: string;
  surface: string;
} {
  if (sev === 'alarm') {
    return {
      text: 'text-rose-300',
      bar: '#F43F5E',
      surface: 'border-rose-500/45 bg-rose-500/5',
    };
  }
  if (sev === 'warn') {
    return {
      text: 'text-amber-300',
      bar: '#F59E0B',
      surface: 'border-amber-500/40 bg-amber-500/5',
    };
  }
  if (sev === 'ok') {
    return {
      text: 'text-emerald-300',
      bar: '#10B981',
      surface: 'border-[#2B2363] bg-[#09061A]',
    };
  }
  return {
    text: 'text-slate-400',
    bar: '#475569',
    surface: 'border-[#251E54] bg-[#09061A]',
  };
}

export const OpticalHealthDiagnosticModal: React.FC<OpticalHealthDiagnosticModalProps> = ({
  ports,
  initialPortId,
  oltPortalUrl,
  onClose,
  onSyncPort,
}) => {
  const selectablePorts = useMemo(() => {
    const fiber = ports.filter(
      (p) => p.media === 'Fiber' || p.group === 'PON' || p.group === 'GE_SFP' || p.group === 'XGE'
    );
    return fiber.length > 0 ? fiber : ports;
  }, [ports]);

  const [selectedPortId, setSelectedPortId] = useState<string>(() => {
    if (ports.some((p) => p.id === initialPortId)) return initialPortId;
    return selectablePorts[0]?.id || ports[0]?.id || '';
  });

  const [loading, setLoading] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [domPayload, setDomPayload] = useState<PortDomResponse | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (initialPortId && ports.some((p) => p.id === initialPortId)) {
      setSelectedPortId(initialPortId);
    }
  }, [initialPortId, ports]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectedPort = useMemo(
    () => ports.find((p) => p.id === selectedPortId) || selectablePorts[0] || null,
    [ports, selectablePorts, selectedPortId]
  );

  const retrievePortDom = useCallback(
    async (portId: string, signal?: AbortSignal) => {
      if (!portId) return;
      setLoading(true);
      setFetchError(null);
      try {
        const params = new URLSearchParams({ portId });
        if (oltPortalUrl.trim()) params.set('url', oltPortalUrl.trim());
        const resp = await fetch(`/api/olt/port-dom?${params.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const data = (await resp.json()) as PortDomResponse & { error?: string };
        if (!resp.ok || !data?.ok) {
          setFetchError(data?.error || 'Failed to retrieve SFP DOM metrics from OLT.');
          return;
        }
        setDomPayload(data);

        if (onSyncPort && data.source === 'live-olt-cgi') {
          const patch: Partial<OltPort> = {};
          if (data.dom.txPowerDbm !== null) patch.txPowerDbm = data.dom.txPowerDbm;
          if (data.dom.rxPowerDbm !== null) patch.rxPowerDbm = data.dom.rxPowerDbm;
          if (data.dom.temperatureC !== null) patch.temperatureC = data.dom.temperatureC;
          if (data.dom.voltageV !== null) patch.voltageV = data.dom.voltageV;
          if (data.dom.biasMa !== null) patch.biasMa = data.dom.biasMa;
          if (Object.keys(patch).length > 0) {
            onSyncPort(portId, patch);
          }
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setFetchError(
          err instanceof Error ? err.message : 'Network error retrieving SFP DOM telemetry.'
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [oltPortalUrl, onSyncPort]
  );

  useEffect(() => {
    if (!selectedPortId) return;
    setDomPayload(null);
    const controller = new AbortController();
    void retrievePortDom(selectedPortId, controller.signal);
    return () => controller.abort();
  }, [selectedPortId, retrievePortDom]);

  const activeThresholds = useMemo(
    () => domPayload?.thresholds || getDefaultThresholds(selectedPortId),
    [domPayload, selectedPortId]
  );

  // Merge retrieved DOM values over local port snapshot so telemetry displays immediately
  const metrics = useMemo(() => {
    const d = domPayload && domPayload.portId === selectedPortId ? domPayload.dom : null;
    const txPowerDbm = d?.txPowerDbm ?? selectedPort?.txPowerDbm ?? null;
    const rxPowerDbm = d?.rxPowerDbm ?? selectedPort?.rxPowerDbm ?? null;
    const temperatureC = d?.temperatureC ?? selectedPort?.temperatureC ?? null;
    const voltageV = d?.voltageV ?? selectedPort?.voltageV ?? null;
    const biasMa = d?.biasMa ?? selectedPort?.biasMa ?? null;
    const crcErrors = d?.crcErrors ?? selectedPort?.crcErrors ?? 0;
    const dropErrors = d?.dropErrors ?? selectedPort?.dropErrors ?? 0;
    const inventory: Partial<SfpModuleInventory> | null =
      d?.sfpInventory || selectedPort?.sfpInventory || null;

    const biasEval = evaluateBand(biasMa, activeThresholds.bias);
    const voltEval = evaluateBand(voltageV, activeThresholds.voltage);
    const tempEval = evaluateBand(temperatureC, activeThresholds.temp);
    const txEval = evaluateBand(txPowerDbm, activeThresholds.txPower);
    const rxEval = evaluateBand(rxPowerDbm, activeThresholds.rxPower);

    // Hardware troubleshooting findings & action steps
    const findings: Array<{
      severity: 'ok' | 'warn' | 'alarm';
      title: string;
      detail: string;
      action: string;
    }> = [];

    if (biasEval.severity === 'alarm') {
      findings.push({
        severity: 'alarm',
        title: `Laser Bias Current Critical (${biasMa?.toFixed(1)} mA)`,
        detail:
          'Laser diode is drawing excessive drive current to sustain optical launch power, indicating severe emitter aging or imminent TX laser failure.',
        action: 'Schedule hot-swap replacement of the SFP transceiver and verify TX optical power.',
      });
    } else if (biasEval.severity === 'warn') {
      findings.push({
        severity: 'warn',
        title: `Elevated Laser Bias Current (${biasMa?.toFixed(1)} mA)`,
        detail:
          'Drive current has drifted above optimal threshold, typical of thermal stress or early laser diode wear.',
        action: 'Monitor bias trend over the next 24h and keep a spare SFP module staged.',
      });
    }

    if (voltEval.severity === 'alarm' || voltEval.severity === 'warn') {
      findings.push({
        severity: voltEval.severity,
        title: `SFP Supply Voltage Out of Spec (${voltageV?.toFixed(2)} V)`,
        detail:
          '3.3V SFP cage rail is outside the +/- 5% MSA SFF-8472 window (3.14V - 3.47V), risking transceiver resets and bit errors.',
        action:
          'Reseat the SFP transceiver to clean cage contacts and inspect OLT chassis PSU voltage rails.',
      });
    }

    if (tempEval.severity === 'alarm' || tempEval.severity === 'warn') {
      findings.push({
        severity: tempEval.severity,
        title: `Transceiver Thermal Stress (${temperatureC?.toFixed(1)} °C)`,
        detail:
          'High case temperature accelerates laser bias drift and shifts optical center wavelength.',
        action:
          'Verify OLT chassis fan tray RPM, clear intake dust filters, and confirm rack airflow clearance.',
      });
    }

    if (txEval.severity === 'alarm' || txEval.severity === 'warn') {
      findings.push({
        severity: txEval.severity,
        title: `TX Launch Power Deviation (${txPowerDbm?.toFixed(2)} dBm)`,
        detail:
          'Transmitter optical output is outside expected optical budget for this port class.',
        action:
          'Clean the LC-UPC/APC SFP optical receptacle with a one-click cleaner and re-test TX launch.',
      });
    }

    if (rxEval.severity === 'alarm' || rxEval.severity === 'warn') {
      findings.push({
        severity: rxEval.severity,
        title: `RX Receive Power Degradation (${rxPowerDbm?.toFixed(2)} dBm)`,
        detail:
          'Incoming optical signal level is low or near receiver sensitivity floor while local SFP TX may be healthy.',
        action:
          'Inspect ODF patch cord for micro-bends, clean connectors, and audit upstream/downstream fusion splices.',
      });
    }

    if (crcErrors > 5 || dropErrors > 5) {
      findings.push({
        severity: 'warn',
        title: `Physical Layer Frame Errors (${crcErrors} CRC / ${dropErrors} Drops)`,
        detail:
          'CRC/FCS or discard counters indicate physical link instability or dirty optical/electrical mating.',
        action: 'Inspect SFP gold fingers, replace patch cord, and verify duplex/speed negotiation.',
      });
    }

    if (findings.length === 0) {
      const anyReported =
        biasMa !== null || voltageV !== null || temperatureC !== null || txPowerDbm !== null;
      findings.push({
        severity: 'ok',
        title: anyReported
          ? 'All Reported SFF-8472 DOM Metrics Within Nominal Range'
          : 'Awaiting Direct Hardware DDM Register Readout',
        detail: anyReported
          ? 'Laser bias current, 3.3V supply voltage rail, transceiver temperature, and optical power margins are healthy.'
          : 'This port has not reported full DDM registers yet. Click Retrieve Live DOM when the OLT endpoint is reachable.',
        action: anyReported
          ? 'No hardware intervention required.'
          : 'Verify OLT portal/SNMP credentials in Auto-Sync configuration.',
      });
    }

    const overallStatus: 'ok' | 'warn' | 'alarm' = findings.some((f) => f.severity === 'alarm')
      ? 'alarm'
      : findings.some((f) => f.severity === 'warn')
      ? 'warn'
      : 'ok';

    return {
      txPowerDbm,
      rxPowerDbm,
      temperatureC,
      voltageV,
      biasMa,
      crcErrors,
      dropErrors,
      packetsRx: d?.packetsRx ?? selectedPort?.packetsRx ?? 0,
      packetsTx: d?.packetsTx ?? selectedPort?.packetsTx ?? 0,
      inventory,
      biasEval,
      voltEval,
      tempEval,
      txEval,
      rxEval,
      findings,
      overallStatus,
    };
  }, [domPayload, selectedPortId, selectedPort, activeThresholds]);

  const handleCopyReport = async () => {
    if (!selectedPort) return;
    const lines = [
      `Optical Health Diagnostic Report — ${selectedPort.label} (${selectedPort.slotPort})`,
      `Status: ${selectedPort.status} | Speed: ${selectedPort.speed} | Source: ${
        domPayload?.source || 'local-snapshot'
      }`,
      `Laser Bias Current: ${metrics.biasMa !== null ? `${metrics.biasMa.toFixed(1)} mA` : 'N/A'} (${metrics.biasEval.label})`,
      `Supply Voltage (VCC): ${metrics.voltageV !== null ? `${metrics.voltageV.toFixed(2)} V` : 'N/A'} (${metrics.voltEval.label})`,
      `Case Temperature: ${metrics.temperatureC !== null ? `${metrics.temperatureC.toFixed(1)} °C` : 'N/A'} (${metrics.tempEval.label})`,
      `TX Power: ${metrics.txPowerDbm !== null ? `${metrics.txPowerDbm.toFixed(2)} dBm` : 'N/A'} (${metrics.txEval.label})`,
      `RX Power: ${metrics.rxPowerDbm !== null ? `${metrics.rxPowerDbm.toFixed(2)} dBm` : 'N/A'} (${metrics.rxEval.label})`,
      `CRC / Drops: ${metrics.crcErrors} / ${metrics.dropErrors}`,
      `Findings:`,
      ...metrics.findings.map((f) => `- [${f.severity.toUpperCase()}] ${f.title}: ${f.action}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard permission failure
    }
  };

  if (!selectedPort) return null;

  const voltPct =
    metrics.voltageV !== null
      ? Math.max(2, Math.min(98, ((metrics.voltageV - 2.9) / (3.7 - 2.9)) * 100))
      : 0;
  const biasPct =
    metrics.biasMa !== null
      ? Math.max(2, Math.min(98, (metrics.biasMa / 85) * 100))
      : 0;
  const tempPct =
    metrics.temperatureC !== null
      ? Math.max(2, Math.min(98, (metrics.temperatureC / 85) * 100))
      : 0;

  const sourceLabel =
    domPayload?.source === 'live-olt-cgi'
      ? 'Live OLT CGI DOM'
      : domPayload?.source === 'live-olt-snmp'
      ? 'Live SNMP DOM'
      : domPayload?.source === 'workspace-cache'
      ? 'Cached OLT Snapshot'
      : 'Local Port Baseline';

  const thresholdRows = [
    {
      name: 'Laser Bias Current',
      current: metrics.biasMa !== null ? `${metrics.biasMa.toFixed(1)} mA` : '--',
      band: activeThresholds.bias,
      evalRes: metrics.biasEval,
    },
    {
      name: 'Supply Voltage (VCC)',
      current: metrics.voltageV !== null ? `${metrics.voltageV.toFixed(2)} V` : '--',
      band: activeThresholds.voltage,
      evalRes: metrics.voltEval,
    },
    {
      name: 'SFP Case Temperature',
      current: metrics.temperatureC !== null ? `${metrics.temperatureC.toFixed(1)} °C` : '--',
      band: activeThresholds.temp,
      evalRes: metrics.tempEval,
    },
    {
      name: 'TX Optical Power',
      current:
        metrics.txPowerDbm !== null
          ? `${metrics.txPowerDbm > 0 ? '+' : ''}${metrics.txPowerDbm.toFixed(2)} dBm`
          : '--',
      band: activeThresholds.txPower,
      evalRes: metrics.txEval,
    },
    {
      name: 'RX Optical Power',
      current: metrics.rxPowerDbm !== null ? `${metrics.rxPowerDbm.toFixed(2)} dBm` : '--',
      band: activeThresholds.rxPower,
      evalRes: metrics.rxEval,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="optical-health-diagnostic-title"
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-xl bg-[#140E38] border border-[#3B3085] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-[#2B2363]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              {metrics.overallStatus === 'alarm' ? (
                <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
              ) : metrics.overallStatus === 'warn' ? (
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              )}
              <h2
                id="optical-health-diagnostic-title"
                className="text-base sm:text-lg font-semibold text-white truncate"
              >
                Optical Health Diagnostic
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#9E97C8] font-mono tabular-nums">
              <span>
                {selectedPort.label} ({selectedPort.slotPort})
              </span>
              <span aria-hidden="true">·</span>
              <span>{selectedPort.media}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedPort.speed}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  selectedPort.status === 'Up' ? 'text-emerald-300 font-medium' : 'text-rose-300'
                }
              >
                Link {selectedPort.status}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-cyan-300">{sourceLabel}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Select optical port"
              value={selectedPortId}
              onChange={(e) => setSelectedPortId(e.target.value)}
              className="rounded-lg bg-[#0B0822] border border-[#342B75] px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
            >
              {selectablePorts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.slotPort}) · {p.status}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void retrievePortDom(selectedPortId)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Retrieving DOM...' : 'Retrieve Live DOM'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Optical Health Diagnostic"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Retrieval Status / Error Strip */}
          {fetchError ? (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
              <span>{fetchError}</span>
              <button
                type="button"
                onClick={() => void retrievePortDom(selectedPortId)}
                className="px-3 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-white font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-[#28205C] bg-[#0B0822] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#B5AFDA]">
                {loading
                  ? `Polling SFF-8472 Digital Optical Monitoring registers for ${selectedPort.id}...`
                  : domPayload?.note || 'Loaded latest local optical baseline.'}
              </span>
              <span className="font-mono text-[11px] text-[#9E97C8] tabular-nums">
                {domPayload?.fetchedAt
                  ? `Polled ${new Date(domPayload.fetchedAt).toLocaleTimeString()}${
                      domPayload.latencyMs ? ` · ${domPayload.latencyMs}ms` : ''
                    }`
                  : 'MSA SFF-8472 DOM'}
              </span>
            </div>
          )}

          {/* Primary SFP DOM Hardware Gauges */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* Laser Bias Current */}
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                severityClasses(metrics.biasEval.severity).surface
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Activity className="w-4 h-4 text-violet-400" />
                  <span>Laser Bias Current</span>
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    severityClasses(metrics.biasEval.severity).text
                  }`}
                >
                  {metrics.biasEval.label}
                </span>
              </div>
              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-white">
                  {metrics.biasMa !== null ? `${metrics.biasMa.toFixed(1)} mA` : '--'}
                </span>
                <span className="text-[11px] text-[#9E97C8]">
                  Spec: {activeThresholds.bias.lowWarn}–{activeThresholds.bias.highWarn} mA
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-[#191242] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${metrics.biasMa !== null ? biasPct : 0}%`,
                      backgroundColor: severityClasses(metrics.biasEval.severity).bar,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-[#8B83B8] tabular-nums">
                  <span>0 mA</span>
                  <span>{activeThresholds.bias.highWarn} mA Warn</span>
                  <span>{activeThresholds.bias.highAlarm} mA Max</span>
                </div>
              </div>
            </div>

            {/* Supply Voltage (VCC) */}
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                severityClasses(metrics.voltEval.severity).surface
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  <span>Supply Voltage (VCC)</span>
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    severityClasses(metrics.voltEval.severity).text
                  }`}
                >
                  {metrics.voltEval.label}
                </span>
              </div>
              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-white">
                  {metrics.voltageV !== null ? `${metrics.voltageV.toFixed(2)} V` : '--'}
                </span>
                <span className="text-[11px] text-[#9E97C8]">
                  Spec: {activeThresholds.voltage.lowWarn}–{activeThresholds.voltage.highWarn} V
                </span>
              </div>
              <div className="space-y-1">
                <div className="relative h-2 rounded-full bg-[#191242] overflow-hidden">
                  <div
                    className="absolute inset-y-0 bg-emerald-500/20 border-x border-emerald-400/40"
                    style={{ left: '30%', width: '41%' }}
                  />
                  {metrics.voltageV !== null && (
                    <div
                      className="absolute top-0 bottom-0 w-2 rounded-full -translate-x-1/2"
                      style={{
                        left: `${voltPct}%`,
                        backgroundColor: severityClasses(metrics.voltEval.severity).bar,
                      }}
                    />
                  )}
                </div>
                <div className="flex justify-between text-[10px] font-mono text-[#8B83B8] tabular-nums">
                  <span>2.90 V</span>
                  <span>3.30 V Nominal</span>
                  <span>3.70 V</span>
                </div>
              </div>
            </div>

            {/* SFP Case Temperature */}
            <div
              className={`rounded-xl border p-4 space-y-2.5 sm:col-span-2 lg:col-span-1 ${
                severityClasses(metrics.tempEval.severity).surface
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Thermometer className="w-4 h-4 text-amber-400" />
                  <span>Case Temperature</span>
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    severityClasses(metrics.tempEval.severity).text
                  }`}
                >
                  {metrics.tempEval.label}
                </span>
              </div>
              <div className="flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-2xl font-bold text-white">
                  {metrics.temperatureC !== null ? `${metrics.temperatureC.toFixed(1)} °C` : '--'}
                </span>
                <span className="text-[11px] text-[#9E97C8]">
                  Warn &gt;{activeThresholds.temp.highWarn}°C
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-[#191242] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${metrics.temperatureC !== null ? tempPct : 0}%`,
                      backgroundColor: severityClasses(metrics.tempEval.severity).bar,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-[#8B83B8] tabular-nums">
                  <span>0 °C</span>
                  <span>55 °C Warn</span>
                  <span>85 °C Max</span>
                </div>
              </div>
            </div>
          </div>

          {/* TX / RX Optical Power + Physical Counters Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="rounded-lg bg-[#09061A] border border-[#28205C] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-sans text-[#9E97C8]">
                <span>TX Launch Power</span>
                <Radio className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="text-lg font-bold text-cyan-300 mt-1">
                {metrics.txPowerDbm !== null
                  ? `${metrics.txPowerDbm > 0 ? '+' : ''}${metrics.txPowerDbm.toFixed(2)} dBm`
                  : '--'}
              </div>
              <div className={`text-[11px] mt-0.5 ${severityClasses(metrics.txEval.severity).text}`}>
                {metrics.txEval.label}
              </div>
            </div>

            <div className="rounded-lg bg-[#09061A] border border-[#28205C] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-sans text-[#9E97C8]">
                <span>RX Optical Power</span>
                <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="text-lg font-bold text-emerald-300 mt-1">
                {metrics.rxPowerDbm !== null ? `${metrics.rxPowerDbm.toFixed(2)} dBm` : '--'}
              </div>
              <div className={`text-[11px] mt-0.5 ${severityClasses(metrics.rxEval.severity).text}`}>
                {metrics.rxEval.label}
              </div>
            </div>

            <div className="rounded-lg bg-[#09061A] border border-[#28205C] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-sans text-[#9E97C8]">
                <span>CRC / Drop Errors</span>
                <Flame className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div
                className={`text-lg font-bold mt-1 ${
                  metrics.crcErrors > 5 || metrics.dropErrors > 5 ? 'text-amber-300' : 'text-white'
                }`}
              >
                {metrics.crcErrors} / {metrics.dropErrors}
              </div>
              <div className="text-[11px] text-[#8B83B8] mt-0.5">
                {metrics.crcErrors === 0 && metrics.dropErrors === 0
                  ? 'Zero frame errors'
                  : 'Inspect physical link'}
              </div>
            </div>

            <div className="rounded-lg bg-[#09061A] border border-[#28205C] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-sans text-[#9E97C8]">
                <span>SFP Identity</span>
                <Cpu className="w-3.5 h-3.5 text-violet-400" />
              </div>
              <div className="text-sm font-bold text-white mt-1.5 truncate">
                {metrics.inventory?.vendor || 'C-Data MSA'} ·{' '}
                {metrics.inventory?.wavelengthNm || (selectedPort.group === 'PON' ? '1490/1310nm' : '1310nm')}
              </div>
              <div className="text-[11px] text-[#8B83B8] mt-0.5 truncate">
                {metrics.inventory?.serialNumber
                  ? `SN: ${metrics.inventory.serialNumber}`
                  : metrics.inventory?.model || selectedPort.slotPort}
              </div>
            </div>
          </div>

          {/* SFF-8472 Threshold Compliance Matrix */}
          <div className="rounded-xl bg-[#09061A] border border-[#28205C] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#221A4F] flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">
                SFF-8472 DOM Threshold Compliance Matrix
              </h3>
              <span className="text-[11px] font-mono text-[#9E97C8]">
                {selectedPort.group === 'PON'
                  ? 'GPON/EPON Class B+/C+ Profile'
                  : selectedPort.group === 'XGE'
                  ? '10G SFP+ Profile'
                  : '1G SFP Profile'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead className="bg-[#110C2E] text-[11px] text-[#9E97C8]">
                  <tr>
                    <th className="px-4 py-2 font-sans font-medium">DOM Parameter</th>
                    <th className="px-3 py-2 text-right">Measured</th>
                    <th className="px-3 py-2 text-right">Low Alarm</th>
                    <th className="px-3 py-2 text-right">Low Warn</th>
                    <th className="px-3 py-2 text-right">High Warn</th>
                    <th className="px-3 py-2 text-right">High Alarm</th>
                    <th className="px-4 py-2 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D1646]">
                  {thresholdRows.map((row) => (
                    <tr key={row.name} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-2 font-sans text-slate-200">{row.name}</td>
                      <td className="px-3 py-2 text-right font-semibold text-white">
                        {row.current}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8B83B8]">
                        {row.band.lowAlarm} {row.band.unit}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8B83B8]">
                        {row.band.lowWarn} {row.band.unit}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8B83B8]">
                        {row.band.highWarn} {row.band.unit}
                      </td>
                      <td className="px-3 py-2 text-right text-[#8B83B8]">
                        {row.band.highAlarm} {row.band.unit}
                      </td>
                      <td
                        className={`px-4 py-2 text-right font-semibold ${
                          severityClasses(row.evalRes.severity).text
                        }`}
                      >
                        {row.evalRes.label}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Hardware Troubleshooting Analysis */}
          <div className="rounded-xl bg-[#09061A] border border-[#28205C] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Wrench className="w-4 h-4 text-cyan-400" />
              <span>Hardware Troubleshooting &amp; Remediation Checklist</span>
            </div>
            <div className="divide-y divide-[#1D1646]">
              {metrics.findings.map((finding, idx) => (
                <div key={idx} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5">
                  {finding.severity === 'alarm' ? (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  ) : finding.severity === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-white">{finding.title}</div>
                    <p className="text-xs text-[#9E97C8] leading-relaxed">{finding.detail}</p>
                    <p className="text-xs text-cyan-300 font-medium">Action: {finding.action}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[#2B2363] bg-[#0D0926] rounded-b-xl">
          <span className="text-[11px] font-mono text-[#9E97C8]">
            SFF-8472 Digital Optical Monitoring · {selectedPort.description || selectedPort.label}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D164A] hover:bg-[#2A2166] text-slate-200 border border-[#342B75] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Copied Report' : 'Copy Diagnostic Report'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-white border border-[#3E3394] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
