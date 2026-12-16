import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Network,
  Power,
  Radio,
  Ruler,
  Thermometer,
  X,
  Zap,
} from 'lucide-react';
import { OltPort, OnuDevice } from '../types/olt';
import { computePortRoadAndReceiveMetrics } from '../utils/ponSfpRoadTelemetry';
import {
  analyzeUplinkPort,
  isUplinkPort,
  loadUplinkConfigs,
  saveUplinkConfig,
} from '../utils/uplinkTelemetry';

interface PortInspectorModalProps {
  port: OltPort;
  connectedOnus: OnuDevice[];
  onClose: () => void;
  onUpdatePort: (portId: string, patch: Partial<OltPort>) => void;
  onNavigateToOnu: (ponPortId: string) => void;
  onOpenPortInsights?: (portId: string) => void;
  onOpenOpticalHealthDiagnostic?: (portId: string) => void;
  readOnly?: boolean;
}

export const PortInspectorModal: React.FC<PortInspectorModalProps> = React.memo(({
  port,
  connectedOnus,
  onClose,
  onUpdatePort,
  onNavigateToOnu,
  onOpenPortInsights,
  onOpenOpticalHealthDiagnostic,
  readOnly = false,
}) => {
  const [description, setDescription] = useState(port.description);
  const [pvid, setPvid] = useState(port.pvid);
  const [measuredCableInput, setMeasuredCableInput] = useState<string>(
    port.measuredCableLengthMeters !== null && port.measuredCableLengthMeters !== undefined
      ? String(port.measuredCableLengthMeters)
      : ''
  );

  useEffect(() => {
    setDescription(port.description);
    setPvid(port.pvid);
    setMeasuredCableInput(
      port.measuredCableLengthMeters !== null && port.measuredCableLengthMeters !== undefined
        ? String(port.measuredCableLengthMeters)
        : ''
    );
  }, [port.id, port.description, port.pvid, port.measuredCableLengthMeters]);

  const isUplink = isUplinkPort(port);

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

  const uplinkSummary = useMemo(() => {
    if (!isUplink) return null;
    const cfgs = loadUplinkConfigs();
    return analyzeUplinkPort(port, null, cfgs[port.id]);
  }, [isUplink, port, uplinkConfigVersion]);

  const roadMetrics = useMemo(() => {
    return computePortRoadAndReceiveMetrics(port, connectedOnus, uplinkSummary, null);
  }, [port, connectedOnus, uplinkSummary]);

  const maxOnuDistanceMeters = useMemo(() => {
    if (connectedOnus.length === 0) return null;
    return Math.round(Math.max(...connectedOnus.map((o) => o.distanceKm || 0)) * 1000);
  }, [connectedOnus]);

  const activeMeasuredMeters = useMemo(() => {
    const trimmed = measuredCableInput.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
  }, [measuredCableInput]);

  const effectiveLengthMeters =
    port.measuredCableLengthMeters !== null &&
    port.measuredCableLengthMeters !== undefined &&
    port.measuredCableLengthMeters > 0
      ? port.measuredCableLengthMeters
      : isUplink && uplinkSummary && uplinkSummary.lengthMeters > 0
      ? uplinkSummary.lengthMeters
      : null;

  const fiberVerification = useMemo(() => {
    const meters = effectiveLengthMeters;
    if (meters === null || meters === undefined) {
      return {
        status: 'unverified' as const,
        label: 'Not Measured',
        detail:
          maxOnuDistanceMeters !== null
            ? `Record OTDR/meter span (farthest ONU: ${maxOnuDistanceMeters.toLocaleString()} m)`
            : 'Enter measured fiber span below to verify installation',
      };
    }
    const lossEstDb = ((meters / 1000) * 0.35).toFixed(2);
    if (maxOnuDistanceMeters !== null && meters < maxOnuDistanceMeters * 0.9) {
      return {
        status: 'mismatch' as const,
        label: 'Span Mismatch',
        detail: `Measured ${meters.toLocaleString()} m is shorter than farthest ONU (${maxOnuDistanceMeters.toLocaleString()} m) · Est. fiber loss ~${lossEstDb} dB`,
      };
    }
    const sourceText =
      isUplink && uplinkSummary?.lengthSource === 'optical-estimated'
        ? 'Optical Budget Estimate'
        : isUplink && uplinkSummary?.lengthSource === 'configured'
        ? 'Configured Span'
        : 'Installation Verified';
    return {
      status: 'verified' as const,
      label: sourceText,
      detail:
        maxOnuDistanceMeters !== null
          ? `Covers farthest ONU (${maxOnuDistanceMeters.toLocaleString()} m) · Est. fiber attenuation ~${lossEstDb} dB`
          : `Span ${(meters / 1000).toFixed(3)} km (${meters.toLocaleString()} m) · Est. fiber loss ~${lossEstDb} dB`,
    };
  }, [effectiveLengthMeters, maxOnuDistanceMeters, isUplink, uplinkSummary?.lengthSource]);

  const handleToggleAdmin = () => {
    if (readOnly) return;
    const nextEnabled = !port.adminEnabled;
    const nextStatus = !nextEnabled
      ? 'Shutdown'
      : port.id === 'PON1' || port.id === 'GE_SFP_2' || port.id === 'MGMT'
      ? 'Up'
      : 'Down';
    onUpdatePort(port.id, { adminEnabled: nextEnabled, status: nextStatus });
  };

  const handleSavePortMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (isUplink) {
      const existing = loadUplinkConfigs()[port.id] || {};
      const nextLen =
        activeMeasuredMeters !== null && activeMeasuredMeters > 0 ? activeMeasuredMeters : undefined;
      saveUplinkConfig(port.id, {
        ...existing,
        peerName: description.trim() || existing.peerName,
        cableLengthMeters: nextLen,
        tgHops: nextLen ? existing.tgHops : undefined,
      });
    }
    onUpdatePort(port.id, {
      description,
      pvid: Number(pvid) || 1,
      measuredCableLengthMeters: activeMeasuredMeters,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-xl bg-[#181242] border border-[#332A73] shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2B2363]">
          <div>
            <h3 className="text-base font-semibold text-white">
              Port {port.label} ({port.slotPort})
            </h3>
            <p className="text-xs text-[#A59ED1] mt-0.5">
              {port.media} Interface · {port.speed} {port.duplex} · Status:{' '}
              <span
                className={
                  port.status === 'Up'
                    ? 'text-emerald-400 font-medium'
                    : port.status === 'Shutdown'
                    ? 'text-amber-300 font-medium'
                    : 'text-slate-300'
                }
              >
                {port.status}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Port Inspector"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Optical DDM Telemetry & Road Exit vs Receive Power (for Fiber ports) */}
          {port.media === 'Fiber' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="text-[11px] text-[#9A92C6]">SFP Tx (মডিউল)</div>
                  <div className="text-sm font-mono font-semibold text-white tabular-nums mt-1">
                    {roadMetrics.sfpTxDbm !== null
                      ? `${roadMetrics.sfpTxDbm > 0 ? '+' : ''}${roadMetrics.sfpTxDbm.toFixed(2)} dBm`
                      : roadMetrics.domUnavailableOnUpLink
                      ? 'DOM N/A'
                      : 'N/A'}
                  </div>
                  {roadMetrics.domUnavailableOnUpLink && (
                    <div className="text-[10px] font-mono text-[#9E97C8] mt-0.5">
                      Link Up (No DDM)
                    </div>
                  )}
                </div>
                <div className="rounded-lg bg-[#120D33] border border-cyan-500/45 p-3">
                  <div className="text-[11px] text-cyan-200">রোডে বের হয়েছে (Road Out)</div>
                  <div className="text-sm font-mono font-bold text-cyan-300 tabular-nums mt-1">
                    {roadMetrics.roadExitDbm !== null
                      ? `${roadMetrics.roadExitDbm > 0 ? '+' : ''}${roadMetrics.roadExitDbm.toFixed(2)} dBm`
                      : roadMetrics.domUnavailableOnUpLink
                      ? 'Optical Up'
                      : 'No Signal'}
                  </div>
                  {roadMetrics.roadFirstTjDbm !== null ? (
                    <div className="text-[10px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                      ১ম TJ (~{roadMetrics.firstTjDistanceM}m): {roadMetrics.roadFirstTjDbm.toFixed(1)} dBm
                    </div>
                  ) : roadMetrics.domUnavailableOnUpLink ? (
                    <div className="text-[10px] font-mono text-[#9E97C8] mt-0.5">
                      SFP DDM Unavailable
                    </div>
                  ) : null}
                </div>
                <div className="rounded-lg bg-[#120D33] border border-emerald-500/35 p-3">
                  <div className="text-[11px] text-emerald-200">OLT রিসিভ (RX)</div>
                  <div className="text-sm font-mono font-semibold text-emerald-300 tabular-nums mt-1">
                    {roadMetrics.oltRxDbm !== null
                      ? `${roadMetrics.oltRxDbm.toFixed(2)} dBm`
                      : roadMetrics.domUnavailableOnUpLink
                      ? 'Link Up'
                      : 'No Signal'}
                  </div>
                  {roadMetrics.roadBudgetLossDb !== null ? (
                    <div className="text-[10px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                      লিংক লস: -{roadMetrics.roadBudgetLossDb.toFixed(2)} dB
                    </div>
                  ) : roadMetrics.domUnavailableOnUpLink ? (
                    <div className="text-[10px] font-mono text-[#9E97C8] mt-0.5">
                      Active Carrier
                    </div>
                  ) : null}
                </div>
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="text-[11px] text-[#9A92C6]">
                    {port.group === 'PON' ? 'ONU রিসিভ (Avg/Min)' : 'Link Capacity'}
                  </div>
                  {port.group === 'PON' ? (
                    <>
                      <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums mt-1">
                        {roadMetrics.onuAvgRxDbm !== null ? `${roadMetrics.onuAvgRxDbm.toFixed(1)} dBm` : '--'}
                      </div>
                      <div className="text-[10px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                        Min {roadMetrics.onuWorstRxDbm !== null ? `${roadMetrics.onuWorstRxDbm.toFixed(1)} dBm` : '--'}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums mt-1">
                        {port.speed} {port.duplex}
                      </div>
                      <div className="text-[10px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                        Load {roadMetrics.utilizationPct}% · {port.status}
                      </div>
                    </>
                  )}
                </div>
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="flex items-center gap-1 text-[11px] text-[#9A92C6]">
                    <Thermometer className="w-3 h-3" />
                    <span>Temp / Bias / VCC</span>
                  </div>
                  <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums mt-1">
                    {port.temperatureC !== null ? `${port.temperatureC.toFixed(1)}°C` : '--'} ·{' '}
                    {port.biasMa !== null ? `${port.biasMa.toFixed(1)}mA` : '--'}
                  </div>
                  <div className="text-[10px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                    Supply: {port.voltageV !== null ? `${port.voltageV.toFixed(2)} V` : '--'}
                  </div>
                </div>
              </div>
              <div className="text-[11px] font-mono text-cyan-200/90 bg-[#120D33] border border-[#28205C] rounded-lg px-3 py-2">
                {roadMetrics.stageSummaryBn}
              </div>

              {/* Quick Fiber Installation Verification Strip */}
              <div
                className={`rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  fiberVerification.status === 'verified'
                    ? 'bg-emerald-500/10 border-emerald-500/35'
                    : fiberVerification.status === 'mismatch'
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-[#120D33] border-[#28205C]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      fiberVerification.status === 'verified'
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                        : fiberVerification.status === 'mismatch'
                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                        : 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300'
                    }`}
                  >
                    <Ruler className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] uppercase tracking-wider font-semibold text-[#B5AFDA]">
                        Measured Cable Length
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold ${
                          fiberVerification.status === 'verified'
                            ? 'text-emerald-300'
                            : fiberVerification.status === 'mismatch'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {fiberVerification.status === 'verified' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : fiberVerification.status === 'mismatch' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : null}
                        <span>{fiberVerification.label}</span>
                      </span>
                    </div>
                    <div className="text-xs text-[#9E97C8] mt-0.5 leading-snug">
                      {fiberVerification.detail}
                    </div>
                  </div>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <div className="text-base font-mono font-bold text-white tabular-nums">
                    {port.measuredCableLengthMeters !== null &&
                    port.measuredCableLengthMeters !== undefined
                      ? `${port.measuredCableLengthMeters.toLocaleString()} m`
                      : effectiveLengthMeters !== null
                      ? `${effectiveLengthMeters.toLocaleString()} m (${
                          uplinkSummary?.lengthSource === 'optical-estimated' ? 'Est.' : 'Config'
                        })`
                      : roadMetrics.displayLengthM > 0
                      ? `${roadMetrics.displayLengthM.toLocaleString()} m${isUplink ? '' : ' (ONU Max)'}`
                      : 'Not Measured'}
                  </div>
                  {(effectiveLengthMeters !== null || roadMetrics.displayLengthM > 0) && (
                    <div className="text-[11px] font-mono text-cyan-300 tabular-nums">
                      {((effectiveLengthMeters ?? roadMetrics.displayLengthM) / 1000).toFixed(3)}{' '}
                      km{roadMetrics.avgOnuM > 0 ? ` · Avg ${roadMetrics.avgOnuM}m` : ' span'}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Traffic (Total / DL / UL), Ping & Error Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">Total BW ({roadMetrics.utilizationPct}%)</div>
              <div className="font-mono text-cyan-300 font-semibold tabular-nums mt-1">
                {roadMetrics.totalMbps.toFixed(1)} Mbps
              </div>
              <div className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                ↓{roadMetrics.downloadMbps.toFixed(1)} / ↑{roadMetrics.uploadMbps.toFixed(1)} M
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">
                {isUplink ? 'Download / Upload' : 'Download (OLT Tx)'}
              </div>
              <div className="font-mono text-emerald-300 font-semibold tabular-nums mt-1">
                ↓ {roadMetrics.downloadMbps.toFixed(2)} Mbps
              </div>
              <div className="text-[10.5px] font-mono text-amber-300 tabular-nums mt-0.5">
                ↑ {roadMetrics.uploadMbps.toFixed(2)} Mbps
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">Ping &amp; Loss</div>
              <div
                className={`font-mono font-semibold tabular-nums mt-1 ${
                  roadMetrics.pingMs === null
                    ? 'text-rose-300'
                    : roadMetrics.pingMs > 18 || roadMetrics.packetLossPct > 1
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {roadMetrics.pingMs !== null ? `${roadMetrics.pingMs} ms` : 'Timeout'} (
                {roadMetrics.packetLossPct}%)
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">CRC / Drops</div>
              <div className="font-mono text-slate-200 tabular-nums mt-1">
                {port.crcErrors} / {port.dropErrors}
              </div>
              <div className="text-[10.5px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                Pkts {(port.packetsRx / 1000).toFixed(0)}k / {(port.packetsTx / 1000).toFixed(0)}k
              </div>
            </div>
          </div>

          {/* Uplink TG-to-TG Span Breakdown */}
          {uplinkSummary && uplinkSummary.tgBoxes.length > 0 && (
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  Uplink TG-to-TG Path ({uplinkSummary.lengthMeters}m · Total Loss -{uplinkSummary.totalTgLossDb.toFixed(2)} dB)
                  {uplinkSummary.tgPowerEstimated && (
                    <span className="ml-1.5 text-[10px] font-mono font-normal text-amber-300/90">
                      (Est. -3.0 dBm Ref)
                    </span>
                  )}
                </span>
                <span className="font-mono text-[11px] text-cyan-300">
                  {uplinkSummary.tgPathSummary}
                </span>
              </div>
              <div className="overflow-x-auto rounded border border-[#231B54] bg-[#0B0722]">
                <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                  <thead className="bg-[#15103B] text-[#9A92C6]">
                    <tr>
                      <th className="px-2.5 py-1.5">Segment</th>
                      <th className="px-2.5 py-1.5 text-right">Dist</th>
                      <th className="px-2.5 py-1.5 text-right">In → Out</th>
                      <th className="px-2.5 py-1.5 text-right">Loss</th>
                      <th className="px-2.5 py-1.5 text-right">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D1646]">
                    {uplinkSummary.tgBoxes.map((tj, idx) => {
                      const peerLabel =
                        uplinkSummary.peerName.length > 16 ? 'Company SFP' : uplinkSummary.peerName;
                      return (
                      <tr key={tj.id}>
                        <td className="px-2.5 py-1.5 text-white">
                          {idx === 0 ? peerLabel : `TG${idx}`} → {tj.name}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-[#9E97C8]">
                          {tj.distanceMeters} m
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-slate-200">
                          {tj.inPowerDbm.toFixed(1)} → {tj.outPowerDbm.toFixed(1)} dBm
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-cyan-300">
                          -{tj.lossDb.toFixed(2)} dB
                        </td>
                        <td
                          className={`px-2.5 py-1.5 text-right ${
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
            </div>
          )}

          {/* Edit Description, PVID & Measured Cable Length */}
          <form onSubmit={handleSavePortMeta} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className={port.media === 'Fiber' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label className="block text-xs text-[#A59ED1] mb-1">Port Description</label>
              <input
                type="text"
                value={description}
                disabled={readOnly}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-400 disabled:opacity-70"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A59ED1] mb-1">Native PVID</label>
              <input
                type="number"
                min={1}
                max={4094}
                value={pvid}
                disabled={readOnly}
                onChange={(e) => setPvid(Number(e.target.value))}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-violet-400 disabled:opacity-70"
              />
            </div>
            {port.media === 'Fiber' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs text-[#A59ED1]">
                    Cable Length (m)
                  </label>
                  {!readOnly && measuredCableInput !== '' && (
                    <button
                      type="button"
                      onClick={() => setMeasuredCableInput('')}
                      className="text-[10.5px] font-mono text-rose-300 hover:text-rose-200 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  placeholder="e.g. 1420"
                  value={measuredCableInput}
                  disabled={readOnly}
                  onChange={(e) => setMeasuredCableInput(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-cyan-200 placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400 disabled:opacity-70"
                />
              </div>
            )}
            <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              {!readOnly ? (
                <button
                  type="button"
                  onClick={handleToggleAdmin}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    port.adminEnabled
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{port.adminEnabled ? 'Admin Shutdown Port' : 'Admin Enable Port'}</span>
                </button>
              ) : (
                <span className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-200">
                  Read-Only Port Inspection
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {port.media === 'Fiber' && onOpenOpticalHealthDiagnostic && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOpticalHealthDiagnostic(port.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#1B1648] hover:bg-[#272066] text-emerald-300 border border-emerald-500/45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Optical Health Diagnostic</span>
                  </button>
                )}
                {isUplink && onOpenPortInsights && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPortInsights(port.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400/50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Network className="w-3.5 h-3.5" />
                    <span>Port Insights</span>
                  </button>
                )}
                {port.group === 'PON' && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateToOnu(port.id);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-indigo-100 border border-[#3E3394] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5 text-emerald-400" />
                    <span>View {connectedOnus.length} ONUs</span>
                  </button>
                )}
                {!readOnly && (
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Apply Settings
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
});
