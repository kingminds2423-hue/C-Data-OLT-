import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarCheck,
  Check,
  Copy,
  Cpu,
  HardDrive,
  Radio,
  ShieldCheck,
  Thermometer,
  X,
  Zap,
} from 'lucide-react';
import { OltPort, OltSystemInfo, OnuDevice, PonThresholdConfig } from '../types/olt';
import { computePortRoadAndReceiveMetrics } from '../utils/ponSfpRoadTelemetry';
import { analyzeUplinkPort, isUplinkPort, loadUplinkConfigs } from '../utils/uplinkTelemetry';
import { getEffectivePonThreshold } from '../utils/ponThresholds';
import { resolvePortSfpInventory } from '../utils/sfpInventory';
import { RxPowerSparkline, RxSparklinePoint } from './RxPowerSparkline';

interface SfpInventoryModalProps {
  port: OltPort;
  systemInfo?: OltSystemInfo | null;
  portOnus: OnuDevice[];
  rx30mSeries: RxSparklinePoint[];
  thresholds: PonThresholdConfig;
  isLive: boolean;
  onClose: () => void;
  onOpenPortInsights?: (portId: string) => void;
}

export const SfpInventoryModal: React.FC<SfpInventoryModalProps> = ({
  port,
  systemInfo,
  portOnus,
  rx30mSeries,
  thresholds,
  isLive,
  onClose,
  onOpenPortInsights,
}) => {
  const [copiedSn, setCopiedSn] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const inventory = useMemo(
    () => resolvePortSfpInventory(port, systemInfo),
    [port, systemInfo]
  );

  const uplinkSummary = useMemo(() => {
    if (!isUplinkPort(port)) return null;
    const cfgs = loadUplinkConfigs();
    return analyzeUplinkPort(port, null, cfgs[port.id]);
  }, [port]);

  const roadMetrics = useMemo(
    () => computePortRoadAndReceiveMetrics(port, portOnus, uplinkSummary, null),
    [port, portOnus, uplinkSummary]
  );

  const effThreshold = useMemo(
    () => getEffectivePonThreshold(thresholds, port.id),
    [thresholds, port.id]
  );

  const isUp = port.status === 'Up';

  const handleCopySn = async () => {
    try {
      await navigator.clipboard.writeText(inventory.serialNumber);
      setCopiedSn(true);
      setTimeout(() => setCopiedSn(false), 1800);
    } catch {
      // ignore clipboard errors in restricted iframes
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sfp-inventory-modal-title"
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl bg-[#140E38] border border-[#3B3085] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#2B2363]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="sfp-inventory-modal-title"
                className="text-base font-semibold text-white font-mono"
              >
                {port.id} · {port.label} ({port.slotPort})
                {port.alias ? (
                  <span className="font-sans text-sm font-medium text-cyan-300"> · {port.alias}</span>
                ) : null}
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  isUp
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>{port.status.toUpperCase()}</span>
              </span>
            </div>
            <p className="text-xs text-[#9E97C8] mt-1">
              {port.description || `${port.group} Optical Interface`} · {port.media} · {port.speed} {port.duplex}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SFP inventory details"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Primary SFP Transceiver Inventory Card */}
          <section className="rounded-xl bg-[#09061A] border border-cyan-500/35 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <span>SFP Transceiver Module Inventory</span>
              </div>
              <span className="text-[11px] font-mono text-cyan-300">
                {inventory.sourceLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                <div className="text-[10.5px] text-[#9E97C8]">Serial Number (S/N)</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-cyan-200 tracking-wide">
                    {inventory.serialNumber}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySn}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1F184D] hover:bg-[#2C2366] text-[10.5px] font-mono text-[#D7D2F5] border border-[#3B3085] cursor-pointer"
                  >
                    {copiedSn ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="text-[10.5px] font-mono text-[#8B83B8] mt-1">
                  Part No: {inventory.partNumber || '--'}
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                <div className="text-[10.5px] text-[#9E97C8]">Transceiver Model</div>
                <div className="mt-1 font-mono text-sm font-bold text-white truncate" title={inventory.model}>
                  {inventory.model}
                </div>
                <div className="text-[10.5px] font-mono text-[#B5AFDA] mt-1">
                  {inventory.formFactor || 'SFP'} · {inventory.wavelengthNm || '1310nm'}
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                <div className="text-[10.5px] text-[#9E97C8]">Vendor / OEM</div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {inventory.vendor}
                </div>
                <div className="text-[10.5px] font-mono text-[#8B83B8] mt-1">
                  Slot Status: {inventory.isPopulated ? 'Module Installed' : 'Standby / No Signal'}
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                <div className="flex items-center justify-between text-[10.5px] text-[#9E97C8]">
                  <span>Last Calibration Date</span>
                  <CalendarCheck className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                  {inventory.lastCalibrationDate}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-mono text-[#B5AFDA]">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  <span>{inventory.calibrationStatus || 'Factory DDM'}</span>
                </div>
              </div>
            </div>
          </section>

          {/* OLT Chassis Hardware Binding */}
          <section className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <HardDrive className="w-4 h-4 text-indigo-400" />
              <span>Host OLT Chassis Hardware Data</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">OLT Model</div>
                <div className="text-white font-semibold mt-0.5">{inventory.chassisModel}</div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Chassis S/N</div>
                <div className="text-cyan-200 font-semibold mt-0.5 truncate" title={inventory.chassisSerial}>
                  {inventory.chassisSerial}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Hardware Rev</div>
                <div className="text-white font-semibold mt-0.5">{inventory.hardwareVersion}</div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Firmware</div>
                <div className="text-emerald-300 font-semibold mt-0.5 truncate" title={inventory.firmwareVersion}>
                  {inventory.firmwareVersion}
                </div>
              </div>
            </div>
          </section>

          {/* Live DDM Diagnostics & 30m RX Sparkline */}
          <section className="rounded-xl bg-[#09061A] border border-[#2C2366] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-white">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-emerald-400" />
                <span>Live DDM &amp; Optical Road Telemetry</span>
              </div>
              <span className="font-mono text-[11px] text-[#9E97C8] tabular-nums">
                {port.group === 'PON'
                  ? `${portOnus.filter((o) => o.status === 'Online').length}/${portOnus.length} ONUs Online`
                  : `PVID ${port.pvid}`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">SFP Tx (Module)</div>
                <div className="text-white font-semibold mt-0.5">
                  {isUp && roadMetrics.sfpTxDbm !== null
                    ? `${roadMetrics.sfpTxDbm > 0 ? '+' : ''}${roadMetrics.sfpTxDbm.toFixed(2)} dBm`
                    : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-cyan-500/35 px-3 py-2">
                <div className="text-[10px] font-sans text-cyan-200">রোডে বের হয়েছে</div>
                <div className="text-cyan-300 font-semibold mt-0.5">
                  {isUp && roadMetrics.roadExitDbm !== null
                    ? `${roadMetrics.roadExitDbm > 0 ? '+' : ''}${roadMetrics.roadExitDbm.toFixed(2)} dBm`
                    : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">OLT Rx (Receive)</div>
                <div className="text-emerald-300 font-semibold mt-0.5">
                  {isUp && roadMetrics.oltRxDbm !== null
                    ? `${roadMetrics.oltRxDbm.toFixed(2)} dBm`
                    : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="flex items-center gap-1 text-[10px] font-sans text-[#9E97C8]">
                  <Thermometer className="w-3 h-3 text-amber-400" />
                  <span>Temperature</span>
                </div>
                <div className="text-white font-semibold mt-0.5">
                  {port.temperatureC !== null ? `${port.temperatureC.toFixed(1)} °C` : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">VCC / Laser Bias</div>
                <div className="text-white font-semibold mt-0.5">
                  {port.voltageV !== null ? `${port.voltageV.toFixed(2)}V` : '--'} ·{' '}
                  {port.biasMa !== null ? `${port.biasMa.toFixed(1)}mA` : '--'}
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#241D54] px-3 py-2">
                <div className="text-[10px] font-sans text-[#9E97C8]">Span / CRC / Drop</div>
                <div className="text-white font-semibold mt-0.5">
                  {roadMetrics.displayLengthM > 0 ? `${roadMetrics.displayLengthM}m` : '--'} ·{' '}
                  {port.crcErrors}/{port.dropErrors}
                </div>
              </div>
            </div>

            <RxPowerSparkline
              portId={port.id}
              isUp={isUp}
              series={rx30mSeries}
              fallbackRxDbm={roadMetrics.oltRxDbm}
              fallbackTxDbm={roadMetrics.sfpTxDbm}
              minRxThresholdDbm={effThreshold.minRxDbm}
              minTxThresholdDbm={port.group === 'PON' ? 1.5 : -8.5}
              label="30m RX / TX Power History"
              isLive={isLive}
            />
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[#2B2363] bg-[#0D0926] rounded-b-xl">
          <div className="text-[11px] font-mono text-[#9E97C8]">
            {roadMetrics.stageSummaryBn}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {onOpenPortInsights && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPortInsights(port.id);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Full Port Insights</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-white border border-[#3E3394] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
