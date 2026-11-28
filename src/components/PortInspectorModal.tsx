import React, { useEffect, useMemo, useState } from 'react';
import {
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
import {
  analyzeUplinkPort,
  isUplinkPort,
  loadUplinkConfigs,
} from '../utils/uplinkTelemetry';

interface PortInspectorModalProps {
  port: OltPort;
  connectedOnus: OnuDevice[];
  onClose: () => void;
  onUpdatePort: (portId: string, patch: Partial<OltPort>) => void;
  onNavigateToOnu: (ponPortId: string) => void;
  onOpenPortInsights?: (portId: string) => void;
}

export const PortInspectorModal: React.FC<PortInspectorModalProps> = React.memo(({
  port,
  connectedOnus,
  onClose,
  onUpdatePort,
  onNavigateToOnu,
  onOpenPortInsights,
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

  const uplinkSummary = useMemo(() => {
    if (!isUplink) return null;
    const cfgs = loadUplinkConfigs();
    return analyzeUplinkPort(port, null, cfgs[port.id]);
  }, [isUplink, port]);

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

  const fiberVerification = useMemo(() => {
    const meters = port.measuredCableLengthMeters;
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
    return {
      status: 'verified' as const,
      label: 'Installation Verified',
      detail:
        maxOnuDistanceMeters !== null
          ? `Covers farthest ONU (${maxOnuDistanceMeters.toLocaleString()} m) · Est. fiber attenuation ~${lossEstDb} dB`
          : `Span verified (${(meters / 1000).toFixed(2)} km) · Est. fiber loss ~${lossEstDb} dB`,
    };
  }, [port.measuredCableLengthMeters, maxOnuDistanceMeters]);

  const handleToggleAdmin = () => {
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
          {/* Optical DDM Telemetry & Fiber Installation Verification (for Fiber ports) */}
          {port.media === 'Fiber' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="text-[11px] text-[#9A92C6]">TX Power</div>
                  <div className="text-sm font-mono font-semibold text-cyan-300 tabular-nums mt-1">
                    {port.txPowerDbm !== null ? `${port.txPowerDbm.toFixed(2)} dBm` : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="text-[11px] text-[#9A92C6]">RX Power</div>
                  <div className="text-sm font-mono font-semibold text-emerald-300 tabular-nums mt-1">
                    {port.rxPowerDbm !== null ? `${port.rxPowerDbm.toFixed(2)} dBm` : 'No Signal'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="flex items-center gap-1 text-[11px] text-[#9A92C6]">
                    <Thermometer className="w-3 h-3" />
                    <span>SFP Temp</span>
                  </div>
                  <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums mt-1">
                    {port.temperatureC !== null ? `${port.temperatureC.toFixed(1)} °C` : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
                  <div className="flex items-center gap-1 text-[11px] text-[#9A92C6]">
                    <Zap className="w-3 h-3" />
                    <span>Bias / Volt</span>
                  </div>
                  <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums mt-1">
                    {port.biasMa !== null ? `${port.biasMa} mA` : 'N/A'}
                  </div>
                </div>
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
                      : 'Not Measured'}
                  </div>
                  {port.measuredCableLengthMeters !== null &&
                    port.measuredCableLengthMeters !== undefined && (
                      <div className="text-[11px] font-mono text-cyan-300 tabular-nums">
                        {(port.measuredCableLengthMeters / 1000).toFixed(2)} km span
                      </div>
                    )}
                </div>
              </div>
            </div>
          )}

          {/* Traffic & Error Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">
                {isUplink ? 'Download (RX from Core)' : 'Live RX Rate'}
              </div>
              <div className="font-mono text-emerald-300 font-semibold tabular-nums mt-1">
                {port.rxMbps.toFixed(2)} Mbps
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">
                {isUplink ? 'Upload (TX to Core)' : 'Live TX Rate'}
              </div>
              <div className="font-mono text-amber-300 font-semibold tabular-nums mt-1">
                {port.txMbps.toFixed(2)} Mbps
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">
                {isUplink ? 'Ping & Loss' : 'Packets (RX/TX)'}
              </div>
              <div className="font-mono text-slate-200 tabular-nums mt-1">
                {uplinkSummary
                  ? `${
                      uplinkSummary.pingMs !== null ? `${uplinkSummary.pingMs} ms` : 'Timeout'
                    } (${uplinkSummary.packetLossPct}%)`
                  : `${(port.packetsRx / 1000).toFixed(1)}k / ${(port.packetsTx / 1000).toFixed(1)}k`}
              </div>
            </div>
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3">
              <div className="text-[#9A92C6]">CRC / Drops</div>
              <div className="font-mono text-slate-200 tabular-nums mt-1">
                {port.crcErrors} / {port.dropErrors}
              </div>
            </div>
          </div>

          {/* Uplink TG-to-TG Span Breakdown */}
          {uplinkSummary && uplinkSummary.tgBoxes.length > 0 && (
            <div className="rounded-lg bg-[#120D33] border border-[#28205C] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  Uplink TG-to-TG Path ({uplinkSummary.lengthMeters}m · Total Loss -{uplinkSummary.totalTgLossDb.toFixed(2)} dB)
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
                    {uplinkSummary.tgBoxes.map((tj, idx) => (
                      <tr key={tj.id}>
                        <td className="px-2.5 py-1.5 text-white">
                          {idx === 0 ? `OLT ${port.label}` : `TG${idx}`} → {tj.name}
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
                    ))}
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
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-400"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A59ED1] mb-1">Native PVID</label>
              <input
                type="number"
                min={1}
                max={4094}
                value={pvid}
                onChange={(e) => setPvid(Number(e.target.value))}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-violet-400"
              />
            </div>
            {port.media === 'Fiber' && (
              <div>
                <label className="block text-xs text-[#A59ED1] mb-1">
                  Cable Length (m)
                </label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  placeholder="e.g. 1420"
                  value={measuredCableInput}
                  onChange={(e) => setMeasuredCableInput(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-cyan-200 placeholder:text-[#6D659C] focus:outline-none focus:border-cyan-400"
                />
              </div>
            )}
            <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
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

              <div className="flex items-center gap-2">
                {isUplink && onOpenPortInsights && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPortInsights(port.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white border border-cyan-400/50 cursor-pointer"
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-indigo-100 border border-[#3E3394] cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5 text-emerald-400" />
                    <span>View {connectedOnus.length} ONUs</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors cursor-pointer"
                >
                  Apply Settings
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
});
