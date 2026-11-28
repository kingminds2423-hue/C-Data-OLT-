import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gauge,
  Link2,
  Radio,
  Ruler,
  Save,
  Wifi,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  OnuDevice,
  SpeedTestResult,
  SpeedTestSample,
} from '../types/olt';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import {
  buildCustomerLifetimeSpeedTestLink,
  computeCustomerSpeedDiagnostics,
  DEFAULT_NPERF_BD_URL,
  resolveCustomerExternalSpeedUrl,
  saveCustomerSpeedPref,
} from '../utils/customerSpeedDiagnostics';
import { CustomerSpeedCheckGrid } from './CustomerSpeedCheckGrid';
import { LiveCustomerSpeedometer } from './LiveCustomerSpeedometer';
import { WhatsAppFaultShareButton } from './WhatsAppFaultShareButton';

interface CustomerSpeedTestModalProps {
  customer: CustomerProfile;
  linkedOnu?: OnuDevice;
  onSaveResult?: (result: SpeedTestResult) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onUpdateCustomerSpeedLink?: (
    customerCode: string,
    patch: { speedTestUrl?: string; autoSpeedTestEnabled?: boolean }
  ) => void;
  onClose: () => void;
}

export const CustomerSpeedTestModal: React.FC<CustomerSpeedTestModalProps> = ({
  customer,
  linkedOnu,
  onSaveResult,
  onInspectLine,
  onUpdateCustomerSpeedLink,
  onClose,
}) => {
  const [samples, setSamples] = useState<SpeedTestSample[]>([]);
  const [lastResult, setLastResult] = useState<SpeedTestResult | null>(null);
  const [customSpeedUrl, setCustomSpeedUrl] = useState<string>(
    () => customer.speedTestUrl || DEFAULT_NPERF_BD_URL
  );
  const [autoLifetimeEnabled, setAutoLifetimeEnabled] = useState<boolean>(
    () => customer.autoSpeedTestEnabled ?? true
  );
  const [copiedLifetime, setCopiedLifetime] = useState(false);
  const [savedLinkFeedback, setSavedLinkFeedback] = useState(false);

  const lifetimeDeepLink = useMemo(
    () => buildCustomerLifetimeSpeedTestLink(customer),
    [customer]
  );

  const optical = useMemo(
    () => (linkedOnu ? analyzeLineOpticalPath(linkedOnu) : null),
    [linkedOnu]
  );

  const separatedDiagnostics = useMemo(
    () => computeCustomerSpeedDiagnostics(customer, linkedOnu || null, samples.length),
    [customer, linkedOnu, samples.length]
  );
  const latestPoint = samples[samples.length - 1];
  const displayDown = lastResult?.downloadMbps ?? latestPoint?.downloadMbps ?? 0;
  const displayUp = lastResult?.uploadMbps ?? latestPoint?.uploadMbps ?? 0;
  const displayPing = lastResult?.pingMs ?? latestPoint?.pingMs ?? 0;
  const rxPowerDbm = linkedOnu?.rxPowerDbm ?? null;
  const lengthMeters = linkedOnu ? Math.round(linkedOnu.distanceKm * 1000) : 0;
  const losStatusText =
    lastResult?.losStatus ||
    (linkedOnu
      ? linkedOnu.status === 'Online'
        ? 'Online · Link Up'
        : `${linkedOnu.status}`
      : 'No ONU Linked');

  const isFaulted =
    linkedOnu?.status === 'LOS' ||
    linkedOnu?.status === 'Offline' ||
    (rxPowerDbm !== null && rxPowerDbm < -25);

  const handleCopyLifetimeLink = async () => {
    try {
      await navigator.clipboard.writeText(lifetimeDeepLink);
      setCopiedLifetime(true);
      setTimeout(() => setCopiedLifetime(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveLifetimeSpeedConfig = () => {
    const cleanUrl = customSpeedUrl.trim() || DEFAULT_NPERF_BD_URL;
    saveCustomerSpeedPref(customer.customerCode, {
      speedTestUrl: cleanUrl,
      autoSpeedTestEnabled: autoLifetimeEnabled,
    });
    onUpdateCustomerSpeedLink?.(customer.customerCode, {
      speedTestUrl: cleanUrl,
      autoSpeedTestEnabled: autoLifetimeEnabled,
    });
    setSavedLinkFeedback(true);
    setTimeout(() => setSavedLinkFeedback(false), 2200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-[#16103D] border border-cyan-500/40 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-[#120C33] border-b border-[#2C2366] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
              <Gauge className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-semibold text-white truncate">
                  Auto System Speed Test &amp; Optical Diagnostic — {customer.fullName}
                </h2>
                <span className="px-2 py-0.5 rounded bg-[#1E1752] border border-[#3B3082] font-mono text-[10.5px] text-cyan-300">
                  CID: {customer.customerCode}
                </span>
              </div>
              <p className="text-[11px] text-[#9E97C8] truncate mt-0.5">
                {customer.packageName} · {customer.phone} ·{' '}
                {linkedOnu
                  ? `${linkedOnu.ponPortId}/ONU ${linkedOnu.onuIndex} (${linkedOnu.mac})`
                  : customer.routerMac
                  ? `Router MAC: ${customer.routerMac}`
                  : 'Unlinked ONU'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Header Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {linkedOnu && onInspectLine && (
              <button
                type="button"
                onClick={() => onInspectLine(linkedOnu)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-indigo-100 border border-[#3E3394] text-xs font-medium cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-amber-300" />
                <span>Inspect Line</span>
              </button>
            )}
            <a
              href={resolveCustomerExternalSpeedUrl({ ...customer, speedTestUrl: customSpeedUrl })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open nPerf BD</span>
            </a>
          </div>

          {/* Video-Style Speedtest Live Speedometer + Real-Time Streaming Telemetry */}
          <LiveCustomerSpeedometer
            customer={customer}
            onu={linkedOnu || null}
            autoStartKey={customer.id}
            autoStart={true}
            variant="modal"
            onTestComplete={(res) => {
              setLastResult(res);
              onSaveResult?.(res);
            }}
            onSamplesChange={(pts) => setSamples(pts)}
            onInspectLine={onInspectLine}
          />

          {/* Lifetime Auto System Speed Test Link Configuration */}
          <div className="rounded-xl bg-[#110C2E] border border-cyan-500/35 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-cyan-300">
                <Link2 className="w-4 h-4 shrink-0" />
                <span>Lifetime Auto System Speed Test Link (কাস্টমারের সাথে স্থায়ী লিংক)</span>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoLifetimeEnabled}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    setAutoLifetimeEnabled(nextVal);
                    saveCustomerSpeedPref(customer.customerCode, {
                      speedTestUrl: customSpeedUrl.trim() || DEFAULT_NPERF_BD_URL,
                      autoSpeedTestEnabled: nextVal,
                    });
                    onUpdateCustomerSpeedLink?.(customer.customerCode, {
                      speedTestUrl: customSpeedUrl.trim() || DEFAULT_NPERF_BD_URL,
                      autoSpeedTestEnabled: nextVal,
                    });
                  }}
                  className="rounded border-cyan-500 bg-[#181242] text-emerald-500"
                />
                <span>Auto Speed Monitor (Lifetime Active)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {/* Permanent App Deep Link */}
              <div className="flex items-center gap-2 rounded-lg bg-[#181242] border border-[#2C2366] px-2.5 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] text-[#9E97C8]">Customer Lifetime Auto-Test Link</div>
                  <div className="font-mono text-[11px] text-cyan-200 truncate" title={lifetimeDeepLink}>
                    {lifetimeDeepLink}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLifetimeLink}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-600/85 hover:bg-cyan-500 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  {copiedLifetime ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedLifetime ? 'Copied!' : 'Copy Link'}</span>
                </button>
              </div>

              {/* Editable External nPerf / Custom Speed Test URL */}
              <div className="flex items-center gap-2 rounded-lg bg-[#181242] border border-[#2C2366] px-2.5 py-1.5">
                <input
                  type="url"
                  value={customSpeedUrl}
                  onChange={(e) => setCustomSpeedUrl(e.target.value)}
                  placeholder="https://www.nperf.com/en/"
                  className="min-w-0 flex-1 bg-transparent text-[11px] font-mono text-white placeholder:text-[#7870A6] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveLifetimeSpeedConfig}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  {savedLinkFeedback ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
                  <span>{savedLinkFeedback ? 'Saved!' : 'Save Lifetime'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* 4 Diagnostic Summary Cards: Ping, Power, Length Meter, LOS Result */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5">
              <div className="flex items-center justify-between text-[#9E97C8]">
                <span>Ping / Jitter</span>
                <Wifi className="w-3.5 h-3.5 text-amber-300" />
              </div>
              <div className="text-lg font-mono font-bold text-white tabular-nums mt-1">
                {displayPing >= 999 ? 'Timeout' : `${displayPing} ms`}
              </div>
              <div className="text-[10.5px] font-mono text-[#9E97C8] mt-0.5 tabular-nums">
                Jitter: {lastResult ? `${lastResult.jitterMs} ms` : '--'} · Loss:{' '}
                {lastResult ? `${lastResult.packetLossPct}%` : `${linkedOnu?.packetLossPct ?? 0}%`}
              </div>
            </div>

            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5">
              <div className="flex items-center justify-between text-[#9E97C8]">
                <span>Optical Power (Rx/Tx)</span>
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div
                className={`text-lg font-mono font-bold tabular-nums mt-1 ${
                  rxPowerDbm === null || rxPowerDbm < -25 ? 'text-rose-400' : 'text-emerald-300'
                }`}
              >
                {rxPowerDbm !== null ? `${rxPowerDbm.toFixed(2)} dBm` : 'LOS / N/A'}
              </div>
              <div className="text-[10.5px] font-mono text-[#9E97C8] mt-0.5 tabular-nums">
                Tx: {linkedOnu?.txPowerDbm !== null && linkedOnu?.txPowerDbm !== undefined ? `${linkedOnu.txPowerDbm.toFixed(2)} dBm` : 'N/A'}
              </div>
            </div>

            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5">
              <div className="flex items-center justify-between text-[#9E97C8]">
                <span>Cable Length Meter</span>
                <Ruler className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="text-lg font-mono font-bold text-cyan-300 tabular-nums mt-1">
                {lengthMeters > 0 ? `${lengthMeters.toLocaleString()} m` : '--'}
              </div>
              <div className="text-[10.5px] font-mono text-[#9E97C8] mt-0.5 tabular-nums">
                {linkedOnu ? `${linkedOnu.distanceKm.toFixed(3)} km · ${linkedOnu.splitterRatio}` : 'Optical distance N/A'}
              </div>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                isFaulted
                  ? 'bg-rose-500/10 border-rose-500/45'
                  : 'bg-emerald-500/10 border-emerald-500/35'
              }`}
            >
              <div className="flex items-center justify-between text-[#9E97C8]">
                <span>LOS &amp; Line Result</span>
                {isFaulted ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </div>
              <div
                className={`text-sm font-mono font-bold mt-1.5 leading-snug ${
                  isFaulted ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {losStatusText}
              </div>
              <div className="text-[10.5px] font-mono text-[#C4BEE8] mt-0.5 truncate">
                {optical ? `${optical.pingStatus} · ${customer.areaZone}` : customer.areaZone}
              </div>
            </div>
          </div>



          {/* Separated OLT vs Billing Speed Check Grid (Totally, Download, Upload, Ping, Power, Problem) */}
          <CustomerSpeedCheckGrid
            diagnostics={separatedDiagnostics}
            customer={customer}
            onu={linkedOnu || null}
            showHeader={false}
            showWhatsAppButton={!optical}
          />

          {/* Optical Diagnostics Advice Footer + WhatsApp Group Share */}
          {optical && (
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0 flex-1">
                <div className="font-semibold text-white">
                  Optical Health: {optical.overallHealth} —{' '}
                  {optical.faultFindingsBn[0] ||
                    optical.highPowerAlertsBn[0] ||
                    optical.splitterFaultsBn[0] ||
                    'সকল অপটিক্যাল প্যারামিটার স্বাভাবিক রয়েছে।'}
                </div>
                <div className="text-[#9E97C8]">
                  OLT Tx: <strong className="text-cyan-300 font-mono">{optical.oltTxDbm} dBm</strong> ·{' '}
                  Splitter ({linkedOnu?.splitterRatio}):{' '}
                  <strong className="text-white font-mono">
                    {optical.splitterStages[0]?.lossDb ?? '--'} dB
                  </strong>{' '}
                  · {optical.tjBoxes.length} TJ Box ({optical.cableLengthMeters} m)
                </div>
              </div>
              <WhatsAppFaultShareButton
                compact
                reportInput={{
                  customer,
                  onu: linkedOnu || null,
                  optical,
                  downMbps: displayDown,
                  upMbps: displayUp,
                  pingMs: displayPing >= 999 ? null : displayPing,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
